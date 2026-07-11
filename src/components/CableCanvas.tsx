import { createEffect, onCleanup, onMount } from "solid-js";
import type { Cable, Patch } from "../core/patch";

interface CableCanvasProps { patch: Patch; selectedOutput?: { module: string; port: string } }

const cableColors = ["oklch(0.50 0.14 150)", "oklch(0.60 0.15 55)", "oklch(0.52 0.13 280)", "oklch(0.55 0.14 20)", "oklch(0.48 0.10 220)"];

export function CableCanvas(props: CableCanvasProps) {
  let canvas!: HTMLCanvasElement;
  let observer: ResizeObserver | undefined;
  let geometryObserver: MutationObserver | undefined;
  let frame = 0;

  const draw = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const stage = canvas.parentElement;
      if (!stage) return;
      const ratio = window.devicePixelRatio || 1;
      const width = 3200; const height = 2000;
      if (canvas.width !== width * ratio) { canvas.width = width * ratio; canvas.height = height * ratio; }
      const context = canvas.getContext("2d");
      if (!context) return;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.clearRect(0, 0, width, height);
      const stageRect = stage.getBoundingClientRect();
      const scale = stageRect.width / width;
      for (const [index, cable] of props.patch.cables.entries()) drawCable(context, stageRect, scale, cable, cable.color ?? cableColors[index % cableColors.length]);
    });
  };

  onMount(() => {
    const stage = canvas.parentElement!;
    observer = new ResizeObserver(draw);
    observer.observe(stage);
    geometryObserver = new MutationObserver(draw);
    geometryObserver.observe(stage, { attributes: true, attributeFilter: ["style"], subtree: true });
    window.addEventListener("resize", draw);
    draw();
  });
  createEffect(() => { props.patch; props.selectedOutput; queueMicrotask(draw); });
  onCleanup(() => { observer?.disconnect(); geometryObserver?.disconnect(); window.removeEventListener("resize", draw); cancelAnimationFrame(frame); });

  return <canvas ref={canvas} class="cable-canvas" aria-hidden="true" />;
}

function drawCable(context: CanvasRenderingContext2D, stage: DOMRect, scale: number, cable: Cable, color: string) {
  const source = document.querySelector<HTMLElement>(`[data-port-key="${CSS.escape(`${cable.sourceModule}:${cable.sourcePort}:output`)}"] .port-jack`);
  const target = document.querySelector<HTMLElement>(`[data-port-key="${CSS.escape(`${cable.targetModule}:${cable.targetPort}:input`)}"] .port-jack`);
  if (!source || !target || scale === 0) return;
  const from = center(source.getBoundingClientRect(), stage, scale); const to = center(target.getBoundingClientRect(), stage, scale); const bend = Math.max(70, Math.abs(to.x - from.x) * 0.48);
  const path = () => { context.beginPath(); context.moveTo(from.x, from.y); context.bezierCurveTo(from.x + bend, from.y, to.x - bend, to.y, to.x, to.y); };
  path(); context.strokeStyle = "oklch(1 0 0 / 0.88)"; context.lineWidth = 8; context.lineCap = "round"; context.stroke();
  path(); context.strokeStyle = color; context.lineWidth = 4.5; context.globalAlpha = 0.96; context.stroke(); context.globalAlpha = 1;
  drawPlug(context, from.x, from.y, color);
  drawPlug(context, to.x, to.y, color);
}

function drawPlug(context: CanvasRenderingContext2D, x: number, y: number, color: string) {
  context.beginPath(); context.arc(x, y, 7, 0, Math.PI * 2); context.fillStyle = "oklch(1 0 0)"; context.fill();
  context.lineWidth = 4; context.strokeStyle = color; context.stroke();
  context.beginPath(); context.arc(x, y, 2.5, 0, Math.PI * 2); context.fillStyle = color; context.fill();
}

const center = (rect: DOMRect, stage: DOMRect, scale: number) => ({ x: (rect.left + rect.width / 2 - stage.left) / scale, y: (rect.top + rect.height / 2 - stage.top) / scale });
