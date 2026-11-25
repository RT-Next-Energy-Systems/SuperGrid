-- AI-5：已經核准、拒絕、逾時或失敗的待核准，收件匣裡的「要求核准」通知標成已讀（之後由 ai/approvals.ts 自動處理）。
UPDATE "user_notifications" AS n
SET "read_at" = now()
FROM "events" AS e, "ai_approvals" AS a
WHERE n."event_id" = e."id"
  AND n."kind" = 'ai.approval_requested'
  AND n."read_at" IS NULL
  AND e."subject_type" = 'ai_approval'
  AND e."subject_id" = a."id"::text
  AND (a."status" <> 'pending' OR a."expires_at" <= now());
