// 3D 模型預覽（PRJ-12、ADR 0037）：three.js（MIT）顯示 KiCad 元件庫的 .wrl（VRML），.step／.stp 用 occt-import-js
// （LGPL-2.1，WebAssembly，見 THIRD_PARTY_NOTICES.md）在瀏覽器端轉成網格。三個函式庫只在開啟 3D 分頁時才動態載入（NFR-6）。
// 只在視角改變時才重繪，不跑常駐的動畫迴圈。
import { useEffect, useRef, useState } from "react";
import { ErrorText } from "../../components/app/ui";
import { t } from "../../i18n";

type State = "loading" | "ready" | "failed";

interface OcctMesh {
  color?: [number, number, number];
  attributes: { position: { array: number[] }; normal?: { array: number[] } };
  index: { array: number[] };
}

export default function Model3D({ url, ext, fill = false }: { url: string; ext: string; /** 填滿父層高度（全螢幕展開時）；容器尺寸改變由 ResizeObserver 重繪，不重新載入模型。 */ fill?: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<State>("loading");

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let disposed = false;
    let cleanup = () => {};
    setState("loading");

    (async () => {
      const [THREE, { OrbitControls }] = await Promise.all([import("three"), import("three/examples/jsm/controls/OrbitControls.js")]);
      const res = await fetch(url, { credentials: "same-origin" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buffer = await res.arrayBuffer();
      if (disposed) return;

      const group = new THREE.Group();
      if (ext === "wrl") {
        const { VRMLLoader } = await import("three/examples/jsm/loaders/VRMLLoader.js");
        group.add(new VRMLLoader().parse(new TextDecoder().decode(buffer), ""));
      } else {
        // STEP：occt-import-js 在瀏覽器端把 B-Rep 轉成三角網格；wasm 檔由 Vite 打包成獨立檔案。
        const [{ default: occtimportjs }, { default: wasmUrl }] = await Promise.all([
          import("occt-import-js") as unknown as Promise<{ default: (o: { locateFile: () => string }) => Promise<{ ReadStepFile: (b: Uint8Array, p: null) => { success: boolean; meshes: OcctMesh[] } }> }>,
          import("occt-import-js/dist/occt-import-js.wasm?url"),
        ]);
        const occt = await occtimportjs({ locateFile: () => wasmUrl });
        const result = occt.ReadStepFile(new Uint8Array(buffer), null);
        if (!result.success || result.meshes.length === 0) throw new Error("STEP parse failed");
        for (const m of result.meshes) {
          const geo = new THREE.BufferGeometry();
          geo.setAttribute("position", new THREE.Float32BufferAttribute(m.attributes.position.array, 3));
          if (m.attributes.normal) geo.setAttribute("normal", new THREE.Float32BufferAttribute(m.attributes.normal.array, 3));
          geo.setIndex(m.index.array);
          if (!m.attributes.normal) geo.computeVertexNormals();
          const color = m.color ? new THREE.Color(m.color[0], m.color[1], m.color[2]) : new THREE.Color(0x9aa0a6);
          group.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, metalness: 0.15, roughness: 0.55, side: THREE.DoubleSide })));
        }
      }
      if (disposed) {
        group.traverse((obj) => {
          const mesh = obj as { geometry?: { dispose?: () => void }; material?: { dispose?: () => void } | Array<{ dispose?: () => void }> };
          mesh.geometry?.dispose?.();
          if (Array.isArray(mesh.material)) mesh.material.forEach((m) => m?.dispose?.());
          else mesh.material?.dispose?.();
        });
        return;
      }

      const scene = new THREE.Scene();
      scene.add(group);
      scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.6));
      const sun = new THREE.DirectionalLight(0xffffff, 2.2);
      sun.position.set(1, -1.5, 2);
      scene.add(sun);

      // 依模型大小擺相機。KiCad 的座標是 Z 軸朝上（板子在 XY 平面）。
      const box = new THREE.Box3().setFromObject(group);
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      const radius = Math.max(size.length() / 2, 0.001);
      const camera = new THREE.PerspectiveCamera(35, 1, radius / 100, radius * 100);
      camera.up.set(0, 0, 1);
      camera.position.copy(center).add(new THREE.Vector3(1, -1.2, 0.9).normalize().multiplyScalar(radius * 3.2));
      camera.lookAt(center);

      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.domElement.style.display = "block";
      renderer.domElement.style.touchAction = "none";
      el.replaceChildren(renderer.domElement);

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.target.copy(center);
      controls.enableDamping = false;
      const render = () => renderer.render(scene, camera);
      controls.addEventListener("change", render);
      const resize = () => {
        const w = el.clientWidth || 1;
        const h = el.clientHeight || 1;
        renderer.setSize(w, h, false);
        renderer.domElement.style.width = `${w}px`;
        renderer.domElement.style.height = `${h}px`;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        render();
      };
      const observer = new ResizeObserver(resize);
      observer.observe(el);
      resize();
      setState("ready");

      cleanup = () => {
        observer.disconnect();
        controls.dispose();
        renderer.dispose();
        scene.traverse((o) => {
          const mesh = o as import("three").Mesh;
          mesh.geometry?.dispose?.();
          const mat = mesh.material;
          for (const m of Array.isArray(mat) ? mat : mat ? [mat] : []) m.dispose();
        });
        renderer.domElement.remove();
      };
    })().catch((err) => {
      console.error("[model3d]", err);
      if (!disposed) setState("failed");
    });

    return () => {
      disposed = true;
      cleanup();
    };
  }, [url, ext]);

  return (
    <div className={`relative ${fill ? "h-full" : "h-[min(70dvh,640px)]"} w-full overflow-hidden rounded-card border border-border bg-card`}>
      <div ref={host} className="absolute inset-0" />
      {state === "loading" && <p className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">{t("kicad.loading3d")}</p>}
      {state === "failed" && (
        <div className="absolute inset-0 flex items-center justify-center p-4">
          <ErrorText error={{ error: "model3d_failed" }} />
        </div>
      )}
    </div>
  );
}
