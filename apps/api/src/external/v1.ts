// 外部整合 API v1（/api/ext/v1/*，ADR 0051）。
import { and, asc, eq, gt, inArray, isNull, or } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { Db } from "../db/client.js";
import { externalInboundEvents } from "../db/schema-external.js";
import { projectMembers, projects, repos, users, workItems, PRIORITIES } from "../db/schema.js";
import { emit } from "../events/emit.js";
import { uuidParam } from "../http.js";
import { type ExternalEnv, extError, requireExternalClient, requireScope, withIdempotency } from "./middleware.js";
import { clientCanAccessProject, createExternalRateLimiter } from "./tokens.js";

export const EXT_API_VERSION = "1";
export const SUPPORTED_EXT_VERSIONS = ["1"] as const;
export const SUPPORTED_INBOUND_EVENTS = [
  "inventory.low_stock",
  "bom.shortage",
  "component.review_required",
  "assembly.build_updated",
  "supplier.risk_detected",
] as const;

const createWorkItemSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().max(10_000).default(""),
  priority: z.enum(PRIORITIES).optional(),
  dueDate: z.iso.date().optional(),
  externalRef: z
    .object({
      system: z.string().trim().min(1).max(64),
      type: z.string().trim().min(1).max(64),
      id: z.string().trim().min(1).max(128),
    })
    .optional(),
});

const inboundEventSchema = z.object({
  event_id: z.string().trim().min(1).max(128),
  event_type: z.string().trim().min(1).max(100),
  aggregate_type: z.string().trim().min(1).max(64),
  aggregate_id: z.string().trim().min(1).max(128),
  version: z.number().int().min(1).default(1),
  occurred_at: z.iso.datetime({ offset: true }),
  source_system: z.string().trim().min(1).max(64),
  idempotency_key: z.string().trim().min(1).max(128),
  payload: z.record(z.string(), z.unknown()).default({}),
});

function parseLimit(raw: string | undefined, fallback = 50) {
  if (!raw) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1) return fallback;
  return Math.min(n, 100);
}

export function externalV1Routes(db: Db, limiter = createExternalRateLimiter()) {
  const app = new Hono<ExternalEnv>();
  app.use("*", requireExternalClient(db, EXT_API_VERSION, limiter));

  /** 能力協商與連線測試（ADR 0051）：不需額外 scope，讓外部系統探測伺服器版本與自身權限。 */
  app.get("/meta", (c) => {
    const { client, effectiveScopes } = c.get("external");
    return c.json({
      apiVersion: EXT_API_VERSION,
      supportedVersions: [...SUPPORTED_EXT_VERSIONS],
      serverTime: new Date().toISOString(),
      client: {
        id: client.id,
        name: client.name,
        slug: client.slug,
        kind: client.kind,
        scopes: [...effectiveScopes].sort(),
        projectIds: client.projectIds,
      },
      capabilities: {
        idempotency: true,
        cursorPagination: true,
        inboundEvents: true,
        webhookSignatures: "hmac-sha256-v1",
        supportedEventTypes: [...SUPPORTED_INBOUND_EVENTS],
      },
    });
  });

  /** 組織成員清單（需 users:read）。 */
  app.get("/users", requireScope("users:read"), async (c) => {
    const limit = parseLimit(c.req.query("limit"));
    const cursor = c.req.query("cursor");
    const activeOnly = c.req.query("activeOnly") !== "false";

    const conditions = [];
    if (activeOnly) conditions.push(eq(users.isActive, true));
    if (cursor) {
      if (!uuidParam.safeParse(cursor).success) {
        return extError(c, 400, "invalid_input", "Invalid cursor.");
      }
      conditions.push(gt(users.id, cursor));
    }

    const rows = await db
      .select({ id: users.id, name: users.name, email: users.email, isActive: users.isActive })
      .from(users)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(asc(users.id))
      .limit(limit + 1);

    const hasMore = rows.length > limit;
    const items = hasMore ? rows.slice(0, limit) : rows;
    return c.json({
      items,
      nextCursor: hasMore ? items[items.length - 1]!.id : null,
      hasMore,
    });
  });

  /** 專案清單（需 projects:read，自動受 client.projectIds 邊界過濾）。 */
  app.get("/projects", requireScope("projects:read"), async (c) => {
    const { client } = c.get("external");
    const limit = parseLimit(c.req.query("limit"));
    const cursor = c.req.query("cursor");
    const includeArchived = c.req.query("includeArchived") === "true";

    if (client.projectIds && client.projectIds.length === 0) {
      return c.json({ items: [], nextCursor: null, hasMore: false });
    }

    const conditions = [];
    if (!includeArchived) conditions.push(isNull(projects.archivedAt));
    if (client.projectIds) {
      conditions.push(inArray(projects.id, client.projectIds));
    } else {
      conditions.push(eq(projects.visibility, "internal"));
    }
    if (cursor) {
      if (!uuidParam.safeParse(cursor).success) {
        return extError(c, 400, "invalid_input", "Invalid cursor.");
      }
      conditions.push(gt(projects.id, cursor));
    }

    const rows = await db
      .select({
        id: projects.id,
        name: projects.name,
        description: projects.description,
        status: projects.status,
        visibility: projects.visibility,
        kind: projects.kind,
        archivedAt: projects.archivedAt,
        updatedAt: projects.updatedAt,
      })
      .from(projects)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(asc(projects.id))
      .limit(limit + 1);

    const hasMore = rows.length > limit;
    const items = hasMore ? rows.slice(0, limit) : rows;
    return c.json({
      items,
      nextCursor: hasMore ? items[items.length - 1]!.id : null,
      hasMore,
    });
  });

  /** 單一專案詳情與綁定 repo（需 projects:read）。 */
  app.get("/projects/:id", requireScope("projects:read"), async (c) => {
    const { client } = c.get("external");
    const id = c.req.param("id");
    if (!uuidParam.safeParse(id).success) return extError(c, 400, "invalid_input", "Invalid project id.");
    if (!clientCanAccessProject(client, id)) return extError(c, 403, "forbidden", "Project outside client scope.");

    const [project] = await db
      .select({
        id: projects.id,
        name: projects.name,
        description: projects.description,
        ownerId: projects.ownerId,
        status: projects.status,
        visibility: projects.visibility,
        kind: projects.kind,
        startDate: projects.startDate,
        dueDate: projects.dueDate,
        archivedAt: projects.archivedAt,
        updatedAt: projects.updatedAt,
      })
      .from(projects)
      .where(eq(projects.id, id));
    if (!project) return extError(c, 404, "not_found", "Project not found.");
    if (project.visibility === "private" && !client.projectIds) {
      return extError(c, 403, "forbidden", "Private project requires explicit projectIds allowlist.");
    }

    const projectRepos = await db
      .select({
        id: repos.id,
        category: repos.category,
        owner: repos.owner,
        name: repos.name,
        displayName: repos.displayName,
        defaultBranch: repos.defaultBranch,
      })
      .from(repos)
      .where(eq(repos.projectId, id))
      .orderBy(asc(repos.sortOrder));

    return c.json({ ...project, repos: projectRepos });
  });

  /** 專案成員（需 projects:read）。 */
  app.get("/projects/:id/members", requireScope("projects:read"), async (c) => {
    const { client } = c.get("external");
    const id = c.req.param("id");
    if (!uuidParam.safeParse(id).success) return extError(c, 400, "invalid_input", "Invalid project id.");
    if (!clientCanAccessProject(client, id)) return extError(c, 403, "forbidden", "Project outside client scope.");

    const [project] = await db.select({ id: projects.id, visibility: projects.visibility }).from(projects).where(eq(projects.id, id));
    if (!project) return extError(c, 404, "not_found", "Project not found.");
    if (project.visibility === "private" && !client.projectIds) {
      return extError(c, 403, "forbidden", "Private project requires explicit projectIds allowlist.");
    }

    const members = await db
      .select({
        userId: users.id,
        name: users.name,
        email: users.email,
        isActive: users.isActive,
        joinedAt: projectMembers.createdAt,
      })
      .from(projectMembers)
      .innerJoin(users, eq(users.id, projectMembers.userId))
      .where(eq(projectMembers.projectId, id));

    return c.json({ items: members });
  });

  /** 在專案建立工作項目（需 work_items:write，支援 Idempotency-Key）。 */
  app.post("/projects/:id/work-items", requireScope("work_items:write"), withIdempotency(db), async (c) => {
    const { client } = c.get("external");
    const projectId = c.req.param("id");
    if (!uuidParam.safeParse(projectId).success) return extError(c, 400, "invalid_input", "Invalid project id.");
    if (!clientCanAccessProject(client, projectId)) return extError(c, 403, "forbidden", "Project outside client scope.");

    const raw = await c.req.json().catch(() => undefined);
    const parsed = createWorkItemSchema.safeParse(raw);
    if (!parsed.success) {
      return extError(c, 400, "invalid_input", "Invalid work item payload.");
    }

    const [project] = await db.select({ id: projects.id, visibility: projects.visibility }).from(projects).where(eq(projects.id, projectId));
    if (!project) return extError(c, 404, "not_found", "Project not found.");
    if (project.visibility === "private" && !client.projectIds) {
      return extError(c, 403, "forbidden", "Private project requires explicit projectIds allowlist.");
    }

    const { title, description, priority, dueDate, externalRef } = parsed.data;
    const body = externalRef
      ? `${description ? `${description}\n\n` : ""}---\nSource: ${externalRef.system} (${externalRef.type}:${externalRef.id})`
      : description;

    const item = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(workItems)
        .values({
          projectId,
          source: "native",
          title,
          body,
          status: "todo",
          priority: priority ?? null,
          dueDate: dueDate ?? null,
        })
        .returning({
          id: workItems.id,
          projectId: workItems.projectId,
          title: workItems.title,
          status: workItems.status,
          priority: workItems.priority,
          dueDate: workItems.dueDate,
          createdAt: workItems.createdAt,
        });

      await emit(tx, {
        type: "work_item.created",
        projectId,
        subjectType: "work_item",
        subjectId: created!.id,
        payload: { title: created!.title, via: "external", clientSlug: client.slug, externalRef: externalRef ?? null },
      });
      return created!;
    });

    return c.json(item, 201);
  });

  /** 接收外部標準事件信封（需 events:write，強制雙重去重與專案權限檢查）。 */
  app.post("/events", requireScope("events:write"), withIdempotency(db), async (c) => {
    const { client } = c.get("external");
    const raw = await c.req.json().catch(() => undefined);
    const parsed = inboundEventSchema.safeParse(raw);
    if (!parsed.success) {
      return extError(c, 400, "invalid_input", "Invalid external event envelope.");
    }

    const evt = parsed.data;
    const projectId = typeof evt.payload.project_id === "string" ? evt.payload.project_id : null;
    if (projectId) {
      if (!uuidParam.safeParse(projectId).success) {
        return extError(c, 400, "invalid_input", "payload.project_id must be a valid UUID.");
      }
      if (!clientCanAccessProject(client, projectId)) {
        return extError(c, 403, "forbidden", "Target project is outside client scope.");
      }
      const [proj] = await db
        .select({ id: projects.id, visibility: projects.visibility })
        .from(projects)
        .where(eq(projects.id, projectId));
      if (!proj) {
        return extError(c, 404, "not_found", "Target project not found.");
      }
      if (proj.visibility === "private" && !client.projectIds) {
        return extError(c, 403, "forbidden", "Private project requires explicit projectIds allowlist.");
      }
    }

    // 雙重去重：event_id 或 idempotency_key 任一重複即視為已處理。
    const [existing] = await db
      .select({ id: externalInboundEvents.id, status: externalInboundEvents.status })
      .from(externalInboundEvents)
      .where(
        and(
          eq(externalInboundEvents.clientId, client.id),
          or(eq(externalInboundEvents.eventId, evt.event_id), eq(externalInboundEvents.idempotencyKey, evt.idempotency_key)),
        ),
      );
    if (existing) {
      return c.json({ status: "duplicate", eventId: evt.event_id, id: existing.id });
    }

    const known = (SUPPORTED_INBOUND_EVENTS as readonly string[]).includes(evt.event_type);
    const recordStatus = known ? "processed" : "ignored";

    const [inserted] = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(externalInboundEvents)
        .values({
          clientId: client.id,
          eventId: evt.event_id,
          eventType: evt.event_type,
          aggregateType: evt.aggregate_type,
          aggregateId: evt.aggregate_id,
          version: evt.version,
          occurredAt: new Date(evt.occurred_at),
          sourceSystem: evt.source_system,
          idempotencyKey: evt.idempotency_key,
          payload: evt.payload,
          status: recordStatus,
        })
        .returning({ id: externalInboundEvents.id, status: externalInboundEvents.status });

      if (known) {
        await emit(tx, {
          type: "external.event_received",
          projectId,
          subjectType: evt.aggregate_type,
          subjectId: evt.aggregate_id,
          payload: {
            eventId: evt.event_id,
            eventType: evt.event_type,
            version: evt.version,
            sourceSystem: evt.source_system,
            clientSlug: client.slug,
            summary: typeof evt.payload.summary === "string" ? evt.payload.summary : undefined,
          },
        });
      }
      return [row!];
    });

    return c.json({ id: inserted!.id, eventId: evt.event_id, status: inserted!.status }, 202);
  });

  return app;
}
