"use client";

import { useEffect, useState, useRef, useCallback, useSyncExternalStore } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft, Upload, Download, Award, Users, Sliders,
  CheckCircle2, AlertCircle, Loader2, Eye, ImageIcon, QrCode, ExternalLink, MousePointerClick, Trash2
} from "lucide-react";
import JSZip from "jszip";
import { saveAs } from "file-saver";
import {
  type CertAttendee,
  type CertConfig,
  DEFAULT_CERT_CONFIG,
  loadImage,
  renderCertificateToCanvas,
  generateCertificateBlob,
} from "@/lib/certificateCanvas";

interface EventInfo {
  id: string;
  eventId?: string;
  name: string;
  date: string;
  venue: string | null;
}

type PlacementField = "name" | "roll" | "branch" | "team" | "qr";

export default function CertificatesPage() {
  const params = useParams();
  const [event, setEvent] = useState<EventInfo | null>(null);
  const [attendees, setAttendees] = useState<CertAttendee[]>([]);
  const [config, setConfig] = useState<CertConfig>(DEFAULT_CERT_CONFIG);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [progress, setProgress] = useState(0);
  const [message, setMessage] = useState({ type: "", text: "" });
  const [activeTab, setActiveTab] = useState<"setup" | "preview">("setup");
  const [previewName, setPreviewName] = useState("Student Full Name");
  const [previewAttendee, setPreviewAttendee] = useState<CertAttendee | null>(null);
  const [activeField, setActiveField] = useState<PlacementField>("name");
  const [isDragging, setIsDragging] = useState(false);

  const origin = useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => ""
  );

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const templateImgRef = useRef<HTMLImageElement | null>(null);

  // ─── Load event + saved config (strictly isolated per eventId) ──
  useEffect(() => {
    let active = true;
    fetch(`/api/admin/events/${params.id}/certificates`)
      .then(r => r.json())
      .then(data => {
        if (!active) return;
        if (data.event) setEvent(data.event);
        setAttendees(Array.isArray(data.attendees) ? data.attendees : []);
        setConfig(
          data.certConfig
            ? { ...DEFAULT_CERT_CONFIG, ...data.certConfig }
            : DEFAULT_CERT_CONFIG
        );
        setPreviewAttendee(null);
        setPreviewName("Student Full Name");
        setMessage({ type: "", text: "" });
        if (fileInputRef.current) fileInputRef.current.value = "";
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [params.id]);

  // ─── Cache loaded template image for smooth drag-to-place ─────
  useEffect(() => {
    if (!config.templateBase64) {
      templateImgRef.current = null;
      return;
    }
    let active = true;
    loadImage(config.templateBase64)
      .then(img => {
        if (active) templateImgRef.current = img;
      })
      .catch(() => {
        if (active) templateImgRef.current = null;
      });
    return () => {
      active = false;
    };
  }, [config.templateBase64]);

  // ─── Draw preview whenever config or preview attendee changes ─
  const drawPreview = useCallback(async () => {
    const canvas = canvasRef.current;
    if (!canvas || !config.templateBase64) return;
    try {
      const img = templateImgRef.current || (await loadImage(config.templateBase64));
      templateImgRef.current = img;
      const matched = previewAttendee || attendees.find(a => a.name === previewName);
      const sampleCertId = matched?.attendanceId || "PREVIEW-CERT-ID";
      const verifyUrl = origin ? `${origin}/verify?cert=${encodeURIComponent(sampleCertId)}` : undefined;
      await renderCertificateToCanvas(
        canvas,
        {
          name: previewName,
          rollNumber: matched?.rollNumber || "23A81A0501",
          branch: matched?.branch || "CSE",
          section: matched?.section || "A",
          teamName: matched?.teamName || "Code Wizards",
        },
        config,
        img,
        verifyUrl
      );
    } catch {
      /* ignore preview load errors */
    }
  }, [config, previewName, previewAttendee, attendees, origin]);

  const selectPlacementField = (field: PlacementField) => {
    setActiveField(field);
    setConfig(prev => {
      if (field === "roll" && !prev.showRoll) return { ...prev, showRoll: true };
      if (field === "branch" && !prev.showBranch) return { ...prev, showBranch: true };
      if (field === "team" && !prev.showTeam) return { ...prev, showTeam: true };
      if (field === "qr" && !prev.showVerifyQr) return { ...prev, showVerifyQr: true };
      return prev;
    });
  };

  const updateFieldPosition = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const clampPct = (v: number) => Math.max(0, Math.min(100, Math.round(v * 10) / 10));
    const xPct = clampPct(((clientX - rect.left) / rect.width) * 100);
    const yPct = clampPct(((clientY - rect.top) / rect.height) * 100);

    setConfig(prev => {
      if (activeField === "name") return { ...prev, nameX: xPct, nameY: yPct };
      if (activeField === "roll") return { ...prev, rollX: xPct, rollY: yPct };
      if (activeField === "branch") return { ...prev, branchX: xPct, branchY: yPct };
      if (activeField === "team") return { ...prev, teamX: xPct, teamY: yPct };
      return { ...prev, qrX: xPct, qrY: yPct };
    });
  };

  const activeCoords =
    activeField === "name"
      ? { x: config.nameX, y: config.nameY }
      : activeField === "roll"
      ? { x: config.rollX, y: config.rollY }
      : activeField === "branch"
      ? { x: config.branchX ?? 50, y: config.branchY ?? 68 }
      : activeField === "team"
      ? { x: config.teamX ?? 50, y: config.teamY ?? 74 }
      : { x: config.qrX ?? 88, y: config.qrY ?? 82 };

  useEffect(() => {
    if (activeTab === "preview") drawPreview();
  }, [activeTab, drawPreview]);

  // ─── Handle template image upload ─────────────────────────────
  const handleTemplateUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setMessage({ type: "error", text: "Please upload an image file (PNG, JPG)." });
      return;
    }
    const reader = new FileReader();
    reader.onload = ev => {
      const base64 = ev.target?.result as string;
      setConfig(prev => ({ ...prev, templateBase64: base64 }));
      setMessage({ type: "success", text: `Template "${file.name}" loaded! Click Save Configuration to store it for this event.` });
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  // ─── Remove certificate config for this event only ─────────────
  const handleRemoveTemplate = async () => {
    if (!confirm(`Remove the certificate template for "${event?.name || "this event"}"? Other events will not be affected.`)) {
      return;
    }
    setRemoving(true);
    setMessage({ type: "", text: "" });
    try {
      const res = await fetch(`/api/admin/events/${params.id}/certificates`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error("Failed to remove");
      setConfig(DEFAULT_CERT_CONFIG);
      templateImgRef.current = null;
      if (fileInputRef.current) fileInputRef.current.value = "";
      setMessage({ type: "success", text: "Certificate template removed for this event." });
    } catch {
      setMessage({ type: "error", text: "Failed to remove certificate template." });
    } finally {
      setRemoving(false);
    }
  };

  // ─── Save config to MongoDB ────────────────────────────────────
  const handleSaveConfig = async () => {
    setSaving(true);
    setMessage({ type: "", text: "" });
    try {
      const res = await fetch(`/api/admin/events/${params.id}/certificates`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(config),
      });
      if (!res.ok) throw new Error("Failed to save");
      setMessage({ type: "success", text: "Certificate configuration saved!" });
    } catch {
      setMessage({ type: "error", text: "Failed to save configuration." });
    } finally {
      setSaving(false);
    }
  };

  // ─── Generate all certificates as ZIP ─────────────────────────
  const handleGenerateZip = async () => {
    if (!config.templateBase64) {
      setMessage({ type: "error", text: "Please upload a certificate template first." });
      return;
    }
    if (attendees.length === 0) {
      setMessage({ type: "error", text: "No students marked present for this event." });
      return;
    }

    setGenerating(true);
    setProgress(0);
    setMessage({ type: "", text: "" });

    try {
      const templateImg = await loadImage(config.templateBase64);
      const zip = new JSZip();
      const folder = zip.folder("certificates")!;

      for (let i = 0; i < attendees.length; i++) {
        const attendee = attendees[i];
        const certId = attendee.attendanceId || attendee.id;
        const verifyUrl = origin
          ? `${origin}/verify?cert=${encodeURIComponent(certId)}`
          : undefined;
        const blob = await generateCertificateBlob(attendee, config, templateImg, verifyUrl);
        const filename = `${attendee.rollNumber}_${attendee.name.replace(/\s+/g, "_")}.png`;
        folder.file(filename, blob);
        setProgress(Math.round(((i + 1) / attendees.length) * 100));
      }

      const zipBlob = await zip.generateAsync({ type: "blob" });
      const eventName = event?.name.replace(/[^a-z0-9]/gi, "_").toLowerCase() || "event";
      saveAs(zipBlob, `${eventName}_certificates.zip`);
      setMessage({ type: "success", text: `✅ ${attendees.length} certificates downloaded!` });
    } catch (err: unknown) {
      setMessage({ type: "error", text: err instanceof Error ? err.message : "Generation failed." });
    } finally {
      setGenerating(false);
      setProgress(0);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64 gap-3 text-slate-500">
        <Loader2 className="w-6 h-6 animate-spin" />
        Loading certificate settings...
      </div>
    );
  }

  const inputCls = "w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 transition-all";

  return (
    <div className="space-y-6 animate-fade-in max-w-5xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <Link
            href={`/admin/events/${params.id}`}
            className="inline-flex items-center gap-2 text-slate-500 hover:text-blue-600 mb-2 transition-colors text-sm font-medium"
          >
            <ArrowLeft className="w-4 h-4" /> Back to Event
          </Link>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-3">
            <Award className="w-7 h-7 text-amber-500" />
            Certificate Generator
          </h1>
          <p className="text-slate-500 dark:text-slate-400 mt-1">
            {event?.name} — {attendees.length} student{attendees.length !== 1 ? "s" : ""} present
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Link
            href="/verify"
            target="_blank"
            className="flex items-center gap-2 px-4 py-3 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl font-semibold text-sm transition-colors"
          >
            <ExternalLink className="w-4 h-4" /> Public Verify Portal
          </Link>
          <button
            onClick={handleGenerateZip}
            disabled={generating || !config.templateBase64 || attendees.length === 0}
            className="flex items-center gap-2 px-6 py-3 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-white rounded-xl font-semibold shadow-lg shadow-amber-500/30 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {generating ? (
              <><Loader2 className="w-5 h-5 animate-spin" /> Generating {progress}%</>
            ) : (
              <><Download className="w-5 h-5" /> Download All ({attendees.length}) ZIP</>
            )}
          </button>
        </div>
      </div>

      {/* Progress bar */}
      {generating && (
        <div className="w-full h-2 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
          <div
            className="h-2 bg-gradient-to-r from-amber-400 to-orange-500 rounded-full transition-all duration-300"
            style={{ width: `${progress}%` }}
          />
        </div>
      )}

      {/* Status message */}
      {message.text && (
        <div className={`p-4 rounded-xl flex items-start gap-3 text-sm ${message.type === "success" ? "bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-400 border border-green-200 dark:border-green-800" : "bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-400 border border-red-200 dark:border-red-800"}`}>
          {message.type === "success" ? <CheckCircle2 className="w-5 h-5 flex-shrink-0" /> : <AlertCircle className="w-5 h-5 flex-shrink-0" />}
          <p>{message.text}</p>
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl w-fit">
        {(["setup", "preview"] as const).map(tab => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`px-5 py-2 rounded-lg text-sm font-semibold capitalize transition-all ${activeTab === tab ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow" : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"}`}
          >
            {tab === "setup" ? <><Sliders className="w-4 h-4 inline mr-1.5" />Setup</> : <><Eye className="w-4 h-4 inline mr-1.5" />Preview</>}
          </button>
        ))}
      </div>

      {activeTab === "setup" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Template Upload */}
          <div className="glass-panel rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <ImageIcon className="w-5 h-5 text-blue-500" /> Certificate Template
              </h3>
              {event?.eventId && (
                <span className="px-2 py-0.5 bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 text-xs font-mono font-bold rounded">
                  {event.eventId}
                </span>
              )}
            </div>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Upload a PNG or JPG template dedicated to <strong>{event?.name}</strong>. Each event stores its own independent certificate template.
            </p>

            <div
              onClick={() => fileInputRef.current?.click()}
              className={`relative flex flex-col items-center justify-center gap-3 p-8 border-2 border-dashed rounded-xl cursor-pointer transition-all hover:border-blue-400 hover:bg-blue-50/50 dark:hover:bg-blue-900/10 ${config.templateBase64 ? "border-green-400 bg-green-50/50 dark:bg-green-900/10" : "border-slate-300 dark:border-slate-600"}`}
            >
              {config.templateBase64 ? (
                <>
                  <CheckCircle2 className="w-10 h-10 text-green-500" />
                  <p className="text-sm font-medium text-green-700 dark:text-green-400">Template loaded for this event! Click to replace.</p>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={config.templateBase64!} alt="Template" className="w-full max-h-40 object-contain rounded-lg mt-2 shadow" />
                </>
              ) : (
                <>
                  <Upload className="w-10 h-10 text-slate-400" />
                  <p className="text-sm font-medium text-slate-600 dark:text-slate-400">Click to upload template</p>
                  <p className="text-xs text-slate-400">PNG, JPG • A4 landscape recommended</p>
                </>
              )}
            </div>
            <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={handleTemplateUpload} />

            {config.templateBase64 && (
              <button
                type="button"
                onClick={handleRemoveTemplate}
                disabled={removing}
                className="w-full flex items-center justify-center gap-2 py-2 bg-red-50 hover:bg-red-100 dark:bg-red-900/20 dark:hover:bg-red-900/40 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-800 rounded-xl text-xs font-semibold transition-colors disabled:opacity-50"
              >
                {removing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                Remove Template for This Event
              </button>
            )}
          </div>

          {/* Text Positioning */}
          <div className="glass-panel rounded-2xl p-6 space-y-4">
            <h3 className="font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <Sliders className="w-5 h-5 text-purple-500" /> Text Settings
            </h3>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Name X Position (%)</label>
                <input type="number" min={0} max={100} value={config.nameX} onChange={e => setConfig(p => ({ ...p, nameX: +e.target.value }))} className={inputCls} />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Name Y Position (%)</label>
                <input type="number" min={0} max={100} value={config.nameY} onChange={e => setConfig(p => ({ ...p, nameY: +e.target.value }))} className={inputCls} />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Font Size (px)</label>
                <input type="number" min={10} max={200} value={config.fontSize} onChange={e => setConfig(p => ({ ...p, fontSize: +e.target.value }))} className={inputCls} />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Max Width (%)</label>
                <input type="number" min={10} max={100} value={config.maxWidth} onChange={e => setConfig(p => ({ ...p, maxWidth: +e.target.value }))} className={inputCls} />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Font Color</label>
                <div className="flex gap-2">
                  <input type="color" value={config.fontColor} onChange={e => setConfig(p => ({ ...p, fontColor: e.target.value }))} className="h-10 w-12 rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer p-1 bg-white dark:bg-slate-800" />
                  <input type="text" value={config.fontColor} onChange={e => setConfig(p => ({ ...p, fontColor: e.target.value }))} className={inputCls} />
                </div>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Font Family</label>
                <select value={config.fontFamily} onChange={e => setConfig(p => ({ ...p, fontFamily: e.target.value }))} className={inputCls}>
                  <option>Georgia</option>
                  <option>Times New Roman</option>
                  <option>Arial</option>
                  <option>Verdana</option>
                  <option>Trebuchet MS</option>
                  <option>Palatino Linotype</option>
                  <option>Book Antiqua</option>
                </select>
              </div>
            </div>

            <label className="flex items-center gap-3 cursor-pointer">
              <div className={`relative w-10 h-6 rounded-full transition-colors ${config.bold ? "bg-blue-600" : "bg-slate-300 dark:bg-slate-600"}`} onClick={() => setConfig(p => ({ ...p, bold: !p.bold }))}>
                <div className={`absolute top-1 w-4 h-4 bg-white rounded-full shadow transition-transform ${config.bold ? "translate-x-5" : "translate-x-1"}`} />
              </div>
              <span className="text-sm font-medium text-slate-700 dark:text-slate-300">Bold Name</span>
            </label>

              <div className="border-t border-slate-200 dark:border-slate-700 pt-3 space-y-3">
              <label className="flex items-center gap-3 cursor-pointer">
                <div className={`relative w-10 h-6 rounded-full transition-colors ${config.showBranch ? "bg-blue-600" : "bg-slate-300 dark:bg-slate-600"}`} onClick={() => setConfig(p => ({ ...p, showBranch: !p.showBranch }))}>
                  <div className={`absolute top-1 w-4 h-4 bg-white rounded-full shadow transition-transform ${config.showBranch ? "translate-x-5" : "translate-x-1"}`} />
                </div>
                <span className="text-sm font-medium text-slate-700 dark:text-slate-300">Show Branch / Department</span>
              </label>
              {config.showBranch && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Branch X (%)</label>
                    <input type="number" min={0} max={100} value={config.branchX ?? 50} onChange={e => setConfig(p => ({ ...p, branchX: +e.target.value }))} className={inputCls} />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Branch Y (%)</label>
                    <input type="number" min={0} max={100} value={config.branchY ?? 68} onChange={e => setConfig(p => ({ ...p, branchY: +e.target.value }))} className={inputCls} />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Font (px)</label>
                    <input type="number" min={10} max={100} value={config.branchFontSize ?? 26} onChange={e => setConfig(p => ({ ...p, branchFontSize: +e.target.value }))} className={inputCls} />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Prefix</label>
                    <input type="text" value={config.branchPrefix ?? ""} placeholder="e.g. Dept: " onChange={e => setConfig(p => ({ ...p, branchPrefix: e.target.value }))} className={inputCls} />
                  </div>
                </div>
              )}
            </div>

            <div className="border-t border-slate-200 dark:border-slate-700 pt-3 space-y-3">
              <label className="flex items-center gap-3 cursor-pointer">
                <div className={`relative w-10 h-6 rounded-full transition-colors ${config.showTeam ? "bg-blue-600" : "bg-slate-300 dark:bg-slate-600"}`} onClick={() => setConfig(p => ({ ...p, showTeam: !p.showTeam }))}>
                  <div className={`absolute top-1 w-4 h-4 bg-white rounded-full shadow transition-transform ${config.showTeam ? "translate-x-5" : "translate-x-1"}`} />
                </div>
                <span className="text-sm font-medium text-slate-700 dark:text-slate-300">Show Team Name (Hackathons / Teams)</span>
              </label>
              {config.showTeam && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Team X (%)</label>
                    <input type="number" min={0} max={100} value={config.teamX ?? 50} onChange={e => setConfig(p => ({ ...p, teamX: +e.target.value }))} className={inputCls} />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Team Y (%)</label>
                    <input type="number" min={0} max={100} value={config.teamY ?? 74} onChange={e => setConfig(p => ({ ...p, teamY: +e.target.value }))} className={inputCls} />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Font (px)</label>
                    <input type="number" min={10} max={100} value={config.teamFontSize ?? 28} onChange={e => setConfig(p => ({ ...p, teamFontSize: +e.target.value }))} className={inputCls} />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Prefix</label>
                    <input type="text" value={config.teamPrefix ?? "Team: "} placeholder="Team: " onChange={e => setConfig(p => ({ ...p, teamPrefix: e.target.value }))} className={inputCls} />
                  </div>
                </div>
              )}
            </div>

            <div className="border-t border-slate-200 dark:border-slate-700 pt-3 space-y-3">
              <label className="flex items-center gap-3 cursor-pointer">
                <div className={`relative w-10 h-6 rounded-full transition-colors ${config.showRoll ? "bg-blue-600" : "bg-slate-300 dark:bg-slate-600"}`} onClick={() => setConfig(p => ({ ...p, showRoll: !p.showRoll }))}>
                  <div className={`absolute top-1 w-4 h-4 bg-white rounded-full shadow transition-transform ${config.showRoll ? "translate-x-5" : "translate-x-1"}`} />
                </div>
                <span className="text-sm font-medium text-slate-700 dark:text-slate-300">Show Roll Number</span>
              </label>
              {config.showRoll && (
                <div className="grid grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Roll X (%)</label>
                    <input type="number" min={0} max={100} value={config.rollX} onChange={e => setConfig(p => ({ ...p, rollX: +e.target.value }))} className={inputCls} />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Roll Y (%)</label>
                    <input type="number" min={0} max={100} value={config.rollY} onChange={e => setConfig(p => ({ ...p, rollY: +e.target.value }))} className={inputCls} />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Roll Font (px)</label>
                    <input type="number" min={10} max={100} value={config.rollFontSize} onChange={e => setConfig(p => ({ ...p, rollFontSize: +e.target.value }))} className={inputCls} />
                  </div>
                </div>
              )}
            </div>

              <div className="border-t border-slate-200 dark:border-slate-700 pt-3 space-y-3">
              <label className="flex items-center gap-3 cursor-pointer">
                <div className={`relative w-10 h-6 rounded-full transition-colors ${config.showBranch ? "bg-blue-600" : "bg-slate-300 dark:bg-slate-600"}`} onClick={() => setConfig(p => ({ ...p, showBranch: !p.showBranch }))}>
                  <div className={`absolute top-1 w-4 h-4 bg-white rounded-full shadow transition-transform ${config.showBranch ? "translate-x-5" : "translate-x-1"}`} />
                </div>
                <span className="text-sm font-medium text-slate-700 dark:text-slate-300">Show Branch / Department</span>
              </label>
              {config.showBranch && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Branch X (%)</label>
                    <input type="number" min={0} max={100} value={config.branchX ?? 50} onChange={e => setConfig(p => ({ ...p, branchX: +e.target.value }))} className={inputCls} />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Branch Y (%)</label>
                    <input type="number" min={0} max={100} value={config.branchY ?? 68} onChange={e => setConfig(p => ({ ...p, branchY: +e.target.value }))} className={inputCls} />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Font (px)</label>
                    <input type="number" min={10} max={100} value={config.branchFontSize ?? 26} onChange={e => setConfig(p => ({ ...p, branchFontSize: +e.target.value }))} className={inputCls} />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Prefix</label>
                    <input type="text" value={config.branchPrefix ?? ""} placeholder="e.g. Dept: " onChange={e => setConfig(p => ({ ...p, branchPrefix: e.target.value }))} className={inputCls} />
                  </div>
                </div>
              )}
            </div>

            <div className="border-t border-slate-200 dark:border-slate-700 pt-3 space-y-3">
              <label className="flex items-center gap-3 cursor-pointer">
                <div className={`relative w-10 h-6 rounded-full transition-colors ${config.showTeam ? "bg-blue-600" : "bg-slate-300 dark:bg-slate-600"}`} onClick={() => setConfig(p => ({ ...p, showTeam: !p.showTeam }))}>
                  <div className={`absolute top-1 w-4 h-4 bg-white rounded-full shadow transition-transform ${config.showTeam ? "translate-x-5" : "translate-x-1"}`} />
                </div>
                <span className="text-sm font-medium text-slate-700 dark:text-slate-300">Show Team Name (Hackathons / Teams)</span>
              </label>
              {config.showTeam && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Team X (%)</label>
                    <input type="number" min={0} max={100} value={config.teamX ?? 50} onChange={e => setConfig(p => ({ ...p, teamX: +e.target.value }))} className={inputCls} />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Team Y (%)</label>
                    <input type="number" min={0} max={100} value={config.teamY ?? 74} onChange={e => setConfig(p => ({ ...p, teamY: +e.target.value }))} className={inputCls} />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Font (px)</label>
                    <input type="number" min={10} max={100} value={config.teamFontSize ?? 28} onChange={e => setConfig(p => ({ ...p, teamFontSize: +e.target.value }))} className={inputCls} />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Prefix</label>
                    <input type="text" value={config.teamPrefix ?? "Team: "} placeholder="Team: " onChange={e => setConfig(p => ({ ...p, teamPrefix: e.target.value }))} className={inputCls} />
                  </div>
                </div>
              )}
            </div>

            <div className="border-t border-slate-200 dark:border-slate-700 pt-3 space-y-3">
              <label className="flex items-center gap-3 cursor-pointer">
                <div className={`relative w-10 h-6 rounded-full transition-colors ${config.showVerifyQr ? "bg-blue-600" : "bg-slate-300 dark:bg-slate-600"}`} onClick={() => setConfig(p => ({ ...p, showVerifyQr: !p.showVerifyQr }))}>
                  <div className={`absolute top-1 w-4 h-4 bg-white rounded-full shadow transition-transform ${config.showVerifyQr ? "translate-x-5" : "translate-x-1"}`} />
                </div>
                <span className="text-sm font-medium text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                  <QrCode className="w-4 h-4 text-blue-500" /> Stamp Verification QR Code
                </span>
              </label>
              {config.showVerifyQr && (
                <div className="grid grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-400">QR X (%)</label>
                    <input type="number" min={0} max={100} value={config.qrX ?? 88} onChange={e => setConfig(p => ({ ...p, qrX: +e.target.value }))} className={inputCls} />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-400">QR Y (%)</label>
                    <input type="number" min={0} max={100} value={config.qrY ?? 82} onChange={e => setConfig(p => ({ ...p, qrY: +e.target.value }))} className={inputCls} />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-400">QR Width (%)</label>
                    <input type="number" min={5} max={40} value={config.qrSize ?? 12} onChange={e => setConfig(p => ({ ...p, qrSize: +e.target.value }))} className={inputCls} />
                  </div>
                </div>
              )}

              <label className="flex items-center gap-3 cursor-pointer pt-1">
                <div className={`relative w-10 h-6 rounded-full transition-colors ${config.allowPublicDownload !== false ? "bg-emerald-600" : "bg-slate-300 dark:bg-slate-600"}`} onClick={() => setConfig(p => ({ ...p, allowPublicDownload: p.allowPublicDownload === false }))}>
                  <div className={`absolute top-1 w-4 h-4 bg-white rounded-full shadow transition-transform ${config.allowPublicDownload !== false ? "translate-x-5" : "translate-x-1"}`} />
                </div>
                <span className="text-sm font-medium text-slate-700 dark:text-slate-300">Allow Student Self-Download on /verify</span>
              </label>
            </div>

            <button
              onClick={handleSaveConfig}
              disabled={saving}
              className="w-full flex items-center justify-center gap-2 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-semibold transition-colors disabled:opacity-60"
            >
              {saving ? <><Loader2 className="w-4 h-4 animate-spin" /> Saving...</> : "Save Configuration"}
            </button>
          </div>
        </div>
      )}

      {activeTab === "preview" && (
        <div className="glass-panel rounded-2xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
            <div className="flex-1">
              <h3 className="font-semibold text-slate-900 dark:text-white mb-1 flex items-center gap-2">
                <MousePointerClick className="w-4 h-4 text-blue-500" />
                Interactive Live Preview (Click or Drag to Place)
              </h3>
              <p className="text-sm text-slate-500">
                Choose a field below, then click or drag directly on the certificate image to position it.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <input
                type="text"
                value={previewName}
                onChange={e => { setPreviewName(e.target.value); setPreviewAttendee(null); }}
                placeholder="Preview name..."
                className="px-4 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 flex-1 sm:w-52"
              />
              <button
                type="button"
                onClick={handleSaveConfig}
                disabled={saving}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-sm font-semibold transition-colors disabled:opacity-60 flex items-center gap-1.5"
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                Save
              </button>
            </div>
          </div>

          {config.templateBase64 && (
            <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-slate-500 mr-1">Place Field:</span>
                {([
                  { id: "name", label: "Name", enabled: true },
                  { id: "roll", label: "Roll No", enabled: config.showRoll },
                  { id: "branch", label: "Branch", enabled: Boolean(config.showBranch) },
                  { id: "team", label: "Team Name", enabled: Boolean(config.showTeam) },
                  { id: "qr", label: "Verify QR", enabled: Boolean(config.showVerifyQr) },
                ] as const).map(item => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => selectPlacementField(item.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 ${
                      activeField === item.id
                        ? "bg-blue-600 text-white shadow"
                        : "bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:border-blue-400"
                    }`}
                  >
                    {item.label}
                    {!item.enabled && (
                      <span className="text-[10px] opacity-60">(off)</span>
                    )}
                  </button>
                ))}
              </div>
              <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                X: {activeCoords.x}% • Y: {activeCoords.y}%
              </span>
            </div>
          )}

          {config.templateBase64 ? (
            <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 select-none">
              <canvas
                ref={canvasRef}
                onPointerDown={e => {
                  setIsDragging(true);
                  e.currentTarget.setPointerCapture(e.pointerId);
                  updateFieldPosition(e.clientX, e.clientY);
                }}
                onPointerMove={e => {
                  if (isDragging) updateFieldPosition(e.clientX, e.clientY);
                }}
                onPointerUp={() => setIsDragging(false)}
                onPointerCancel={() => setIsDragging(false)}
                className={`w-full touch-none ${isDragging ? "cursor-grabbing" : "cursor-crosshair"}`}
              />
            </div>
          ) : (
            <div className="p-16 flex flex-col items-center gap-3 text-slate-400 border-2 border-dashed border-slate-200 dark:border-slate-700 rounded-xl">
              <ImageIcon className="w-12 h-12 opacity-30" />
              <p className="text-sm">Upload a template in Setup to see a preview here.</p>
            </div>
          )}
        </div>
      )}

      {/* Attendee list */}
      <div className="glass-panel rounded-2xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between">
          <h3 className="font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <Users className="w-5 h-5 text-green-500" /> Present Students ({attendees.length})
          </h3>
          <span className="text-xs text-slate-500">Certificates will be generated for all students below</span>
        </div>
        {attendees.length === 0 ? (
          <div className="p-12 text-center text-slate-500">
            <Users className="w-12 h-12 mx-auto mb-3 opacity-20" />
            <p>No students have been marked present for this event yet.</p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-96 overflow-y-auto">
            {attendees.map((a, i) => (
              <div key={a.id} className="px-4 py-3 flex items-center gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/30 transition-colors">
                <span className="text-xs font-mono text-slate-400 w-6">{i + 1}</span>
                <CheckCircle2 className="w-4 h-4 text-green-500 flex-shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-slate-900 dark:text-white text-sm truncate">{a.name}</p>
                  <p className="text-xs text-slate-500 font-mono">
                    {a.rollNumber} {a.branch ? `• ${a.branch}` : ""} {a.section ? `- ${a.section}` : ""} {a.teamName ? `• Team: ${a.teamName}` : ""}
                  </p>
                </div>
                <button
                  onClick={() => { setPreviewAttendee(a); setPreviewName(a.name); setActiveTab("preview"); }}
                  className="text-xs text-blue-600 dark:text-blue-400 hover:underline flex-shrink-0"
                >
                  Preview
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
