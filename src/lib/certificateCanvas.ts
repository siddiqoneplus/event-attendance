import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { QRCodeSVG } from "qrcode.react";

export interface CertAttendee {
  id: string;
  attendanceId?: string;
  rollNumber: string;
  name: string;
  branch: string | null;
  section: string | null;
  teamName?: string | null;
}

export interface CertRenderInput {
  name: string;
  rollNumber: string;
  branch?: string | null;
  section?: string | null;
  teamName?: string | null;
}

export interface CertConfig {
  templateBase64: string | null;
  nameX: number;
  nameY: number;
  fontSize: number;
  fontColor: string;
  fontFamily: string;
  bold: boolean;
  maxWidth: number;
  showRoll: boolean;
  rollX: number;
  rollY: number;
  rollFontSize: number;
  showBranch?: boolean;
  branchX?: number;
  branchY?: number;
  branchFontSize?: number;
  branchPrefix?: string;
  showTeam?: boolean;
  teamX?: number;
  teamY?: number;
  teamFontSize?: number;
  teamPrefix?: string;
  showVerifyQr?: boolean;
  qrX?: number;
  qrY?: number;
  qrSize?: number;
  allowPublicDownload?: boolean;
}

export const DEFAULT_CERT_CONFIG: CertConfig = {
  templateBase64: null,
  nameX: 50,
  nameY: 55,
  fontSize: 52,
  fontColor: "#1e3a5f",
  fontFamily: "Georgia",
  bold: true,
  maxWidth: 70,
  showRoll: false,
  rollX: 50,
  rollY: 62,
  rollFontSize: 28,
  showBranch: false,
  branchX: 50,
  branchY: 68,
  branchFontSize: 26,
  branchPrefix: "",
  showTeam: false,
  teamX: 50,
  teamY: 74,
  teamFontSize: 28,
  teamPrefix: "Team: ",
  showVerifyQr: false,
  qrX: 88,
  qrY: 82,
  qrSize: 12,
  allowPublicDownload: true,
};

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Failed to load image"));
    img.src = src;
  });
}

async function renderQrImage(value: string, pxSize: number): Promise<HTMLImageElement> {
  const container = document.createElement("div");
  const root = createRoot(container);
  try {
    root.render(
      createElement(QRCodeSVG, {
        value,
        size: Math.max(120, Math.round(pxSize)),
        level: "M",
        includeMargin: true,
        bgColor: "#ffffff",
        fgColor: "#0f172a",
      })
    );
    // Allow React 19 root commit to flush
    await new Promise<void>((r) => requestAnimationFrame(() => r()));
    const svg = container.querySelector("svg");
    if (!svg) throw new Error("Failed to render QR SVG");
    const svgData = new XMLSerializer().serializeToString(svg);
    const dataUrl =
      "data:image/svg+xml;base64," +
      btoa(unescape(encodeURIComponent(svgData)));
    return await loadImage(dataUrl);
  } finally {
    root.unmount();
  }
}

export async function renderCertificateToCanvas(
  canvas: HTMLCanvasElement,
  attendee: CertRenderInput,
  config: CertConfig,
  templateImg: HTMLImageElement,
  verifyUrl?: string
): Promise<void> {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  canvas.width = templateImg.width;
  canvas.height = templateImg.height;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(templateImg, 0, 0);

  const maxPx = (config.maxWidth / 100) * canvas.width;

  // Draw attendee name
  ctx.font = `${config.bold ? "bold " : ""}${config.fontSize}px ${config.fontFamily}`;
  ctx.fillStyle = config.fontColor;
  ctx.textAlign = "center";
  ctx.fillText(
    attendee.name,
    (config.nameX / 100) * canvas.width,
    (config.nameY / 100) * canvas.height,
    maxPx
  );

  // Draw roll number if enabled
  if (config.showRoll) {
    ctx.font = `${config.rollFontSize}px ${config.fontFamily}`;
    ctx.fillStyle = config.fontColor;
    ctx.textAlign = "center";
    ctx.fillText(
      attendee.rollNumber,
      (config.rollX / 100) * canvas.width,
      (config.rollY / 100) * canvas.height,
      maxPx
    );
  }

  // Draw branch if enabled
  if (config.showBranch && attendee.branch) {
    ctx.font = `${config.branchFontSize ?? 26}px ${config.fontFamily}`;
    ctx.fillStyle = config.fontColor;
    ctx.textAlign = "center";
    const text = `${config.branchPrefix ?? ""}${attendee.branch}`;
    ctx.fillText(
      text,
      ((config.branchX ?? 50) / 100) * canvas.width,
      ((config.branchY ?? 68) / 100) * canvas.height,
      maxPx
    );
  }

  // Draw team name if enabled
  if (config.showTeam && attendee.teamName) {
    ctx.font = `${config.teamFontSize ?? 28}px ${config.fontFamily}`;
    ctx.fillStyle = config.fontColor;
    ctx.textAlign = "center";
    const text = `${config.teamPrefix ?? "Team: "}${attendee.teamName}`;
    ctx.fillText(
      text,
      ((config.teamX ?? 50) / 100) * canvas.width,
      ((config.teamY ?? 74) / 100) * canvas.height,
      maxPx
    );
  }

  // Draw verification QR code if enabled
  if (config.showVerifyQr && verifyUrl) {
    const qrWidthPx = Math.max(48, ((config.qrSize ?? 12) / 100) * canvas.width);
    const qrImg = await renderQrImage(verifyUrl, qrWidthPx);
    const centerX = ((config.qrX ?? 88) / 100) * canvas.width;
    const centerY = ((config.qrY ?? 82) / 100) * canvas.height;
    const x = centerX - qrWidthPx / 2;
    const y = centerY - qrWidthPx / 2;

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(x, y, qrWidthPx, qrWidthPx);
    ctx.drawImage(qrImg, x, y, qrWidthPx, qrWidthPx);
  }
}

export async function generateCertificateBlob(
  attendee: CertRenderInput,
  config: CertConfig,
  templateImg: HTMLImageElement,
  verifyUrl?: string
): Promise<Blob> {
  const offscreen = document.createElement("canvas");
  await renderCertificateToCanvas(offscreen, attendee, config, templateImg, verifyUrl);
  return new Promise((resolve, reject) => {
    offscreen.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Failed to export certificate PNG"));
    }, "image/png");
  });
}
