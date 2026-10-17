import GUI from "lil-gui";
import type { RenderSettings } from "../RenderSettings";
import { createRenderSettings } from "../RenderSettings";
import { buildTree } from "./Layout";
import { walkTree } from "./Tree";
import { makeDraggable, wireActions, wireModifiedIndicators } from "./Wiring";

export function createDebugGui(
  settings: RenderSettings,
  onSettingsChanged?: () => void,
  onClose?: () => void,
): GUI {
  const gui = new GUI({ title: "Render Settings", width: 320 });
  gui.domElement.style.position = "fixed";
  gui.domElement.style.top = "8px";
  gui.domElement.style.right = "8px";
  gui.domElement.style.zIndex = "100";
  // terron 16.10 (владелец: «панель отладки рендера — крестик бы»): закрыть
  // панель совсем, а не только свернуть заголовком.
  if (onClose) {
    const x = document.createElement("button");
    x.textContent = "×";
    x.title = "Close";
    x.className = "terron-debug-close";
    x.style.cssText =
      "position:absolute;top:0;right:0;width:28px;height:100%;max-height:28px;" +
      "background:transparent;border:0;color:inherit;font-size:18px;cursor:pointer;z-index:2";
    x.addEventListener("pointerdown", (e) => e.stopPropagation());
    x.addEventListener("click", (e) => {
      e.stopPropagation();
      onClose();
    });
    gui.domElement.style.position = "fixed";
    gui.domElement.appendChild(x);
  }

  makeDraggable(gui);

  const defaults = createRenderSettings();
  const props = walkTree(buildTree(settings, defaults), gui);

  wireActions(gui, settings, props, onSettingsChanged);
  wireModifiedIndicators(gui, props, onSettingsChanged);

  gui.close();
  return gui;
}
