"use client";

import { useEffect, useState, useMemo, useCallback } from "react";
import { useParams } from "next/navigation";
import {
  Calendar,
  MapPin,
  Users,
  Clock,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Download,
  QrCode,
  Sparkles,
  Lock,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import {
  calculateStudentYear,
  DEFAULT_CONFIG,
  type RollNumberConfig,
} from "@/lib/rollNumber";

interface PublicEvent {
  id: string;
  eventId: string;
  name: string;
  description: string | null;
  date: string;
  startTime: string;
  endTime: string;
  venue: string | null;
  status: string;
  registrationOpen: boolean;
  maxParticipants: number | null;
  allowedBranches: string[];
  registrationDeadline: string | null;
  registeredCount: number;
  closedReason: string | null;
}

interface RegisteredParticipant {
  rollNumber: string;
  name: string;
  branch: string | null;
  section: string | null;
  academicYear: string | null;
}

export default function PublicRegisterPage() {
  const params = useParams();
  const eventIdParam = String(params.eventId || "");

  const [event, setEvent] = useState<PublicEvent | null>(null);
  const [rollConfig, setRollConfig] = useState<RollNumberConfig>(DEFAULT_CONFIG);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  const [rollNumber, setRollNumber] = useState("");
  const [name, setName] = useState("");
  const [branch, setBranch] = useState("");
  const [section, setSection] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [confirmation, setConfirmation] = useState<{
    alreadyRegistered: boolean;
    message: string;
    participant: RegisteredParticipant;
  } | null>(null);

  const applyEventResponse = useCallback((data: { event?: PublicEvent; rollNumberConfig?: RollNumberConfig }) => {
    if (data.event) {
      setEvent(data.event);
      if (
        Array.isArray(data.event.allowedBranches) &&
        data.event.allowedBranches.length === 1
      ) {
        setBranch(data.event.allowedBranches[0]);
      }
    }
    if (data.rollNumberConfig) {
      setRollConfig(data.rollNumberConfig);
    }
  }, []);

  const fetchEventDetails = useCallback(async () => {
    try {
      const res = await fetch(`/api/public/register/${encodeURIComponent(eventIdParam)}`);
      if (res.status === 404) {
        setNotFound(true);
        setLoading(false);
        return;
      }
      const data = await res.json();
      applyEventResponse(data);
    } catch {
      setError("Could not load event details. Please refresh and try again.");
    } finally {
      setLoading(false);
    }
  }, [eventIdParam, applyEventResponse]);

  useEffect(() => {
    let active = true;
    fetch(`/api/public/register/${encodeURIComponent(eventIdParam)}`)
      .then(async (res) => {
        if (!active) return;
        if (res.status === 404) {
          setNotFound(true);
          setLoading(false);
          return;
        }
        const data = await res.json();
        if (!active) return;
        applyEventResponse(data);
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setError("Could not load event details. Please refresh and try again.");
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [eventIdParam, applyEventResponse]);

  const rollCheck = useMemo(() => {
    if (!rollNumber.trim()) return null;
    return calculateStudentYear(rollNumber.trim().toUpperCase(), rollConfig);
  }, [rollNumber, rollConfig]);

  const seatsRemaining =
    event && event.maxParticipants !== null
      ? Math.max(0, event.maxParticipants - event.registeredCount)
      : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);

    try {
      const res = await fetch(`/api/public/register/${encodeURIComponent(eventIdParam)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rollNumber: rollNumber.trim().toUpperCase(),
          name: name.trim(),
          branch: branch.trim().toUpperCase(),
          section: section.trim().toUpperCase(),
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(data.error || "Registration failed. Please check your details.");
        return;
      }

      setConfirmation({
        alreadyRegistered: Boolean(data.alreadyRegistered),
        message: data.message || "Registration confirmed!",
        participant: data.participant,
      });
      await fetchEventDetails();
    } catch {
      setError("Network error. Please check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadPass = () => {
    const svg = document.getElementById("student-entry-qr");
    if (!svg || !confirmation) return;
    const svgData = new XMLSerializer().serializeToString(svg);
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    const img = new Image();
    img.onload = () => {
      canvas.width = 520;
      canvas.height = 600;
      if (ctx) {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 60, 40, 400, 400);
        ctx.fillStyle = "#0f172a";
        ctx.font = "bold 24px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(confirmation.participant.name, 260, 480);
        ctx.fillStyle = "#475569";
        ctx.font = "20px monospace";
        ctx.fillText(confirmation.participant.rollNumber, 260, 515);
        if (event) {
          ctx.font = "16px sans-serif";
          ctx.fillText(`${event.name} (${event.eventId})`, 260, 555);
        }
      }
      const pngUrl = canvas.toDataURL("image/png");
      const a = document.createElement("a");
      a.href = pngUrl;
      a.download = `${confirmation.participant.rollNumber}_${event?.eventId || "pass"}.png`;
      a.click();
    };
    img.src =
      "data:image/svg+xml;base64," + btoa(unescape(encodeURIComponent(svgData)));
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50/40 to-purple-50/40 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950 flex items-center justify-center p-4">
        <Loader2 className="w-10 h-10 text-blue-600 animate-spin" />
      </div>
    );
  }

  if (notFound || !event) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50/40 to-purple-50/40 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950 flex items-center justify-center p-4">
        <div className="glass-panel rounded-2xl p-8 max-w-md w-full text-center space-y-3">
          <AlertCircle className="w-12 h-12 text-red-500 mx-auto" />
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            Event Not Found
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            This registration link is invalid or the event no longer exists.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50/40 to-purple-50/40 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950 py-10 px-4">
      <div className="max-w-xl mx-auto space-y-6 animate-fade-in">
        {/* Brand header */}
        <div className="text-center">
          <p className="text-xs font-semibold uppercase tracking-widest text-blue-600 dark:text-blue-400">
            Smart Attendance • Event Registration
          </p>
        </div>

        {/* Event Info Card */}
        <div className="glass-panel rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="px-2.5 py-1 bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300 text-xs font-bold rounded-md">
              {event.eventId}
            </span>
            {seatsRemaining !== null && !event.closedReason && (
              <span
                className={`px-2.5 py-1 text-xs font-semibold rounded-md flex items-center gap-1.5 ${
                  seatsRemaining <= 10
                    ? "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300"
                    : "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300"
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                {seatsRemaining} {seatsRemaining === 1 ? "seat" : "seats"} left
              </span>
            )}
          </div>

          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
              {event.name}
            </h1>
            {event.description && (
              <p className="text-sm text-slate-600 dark:text-slate-300 mt-2 leading-relaxed">
                {event.description}
              </p>
            )}
          </div>

          <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-slate-600 dark:text-slate-300 pt-1">
            <span className="flex items-center gap-1.5">
              <Calendar className="w-4 h-4 text-blue-500" />
              {event.date} ({event.startTime} – {event.endTime})
            </span>
            <span className="flex items-center gap-1.5">
              <MapPin className="w-4 h-4 text-purple-500" />
              {event.venue || "TBA"}
            </span>
            {event.registrationDeadline && (
              <span className="flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-amber-500" />
                Closes {new Date(event.registrationDeadline).toLocaleString()}
              </span>
            )}
          </div>

          {event.allowedBranches.length > 0 && (
            <div className="pt-2 border-t border-slate-200/70 dark:border-slate-700/60 flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-slate-500 dark:text-slate-400 mr-1">
                Eligible branches:
              </span>
              {event.allowedBranches.map((b) => (
                <span
                  key={b}
                  className="px-2 py-0.5 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded font-medium"
                >
                  {b}
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Confirmation Pass */}
        {confirmation ? (
          <div className="glass-panel rounded-2xl p-6 sm:p-8 text-center space-y-5 border-t-4 border-t-emerald-500">
            <div className="w-14 h-14 rounded-full bg-emerald-100 dark:bg-emerald-900/30 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-8 h-8 text-emerald-600 dark:text-emerald-400" />
            </div>

            <div>
              <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center justify-center gap-2">
                {confirmation.alreadyRegistered
                  ? "Already Registered"
                  : "Registration Confirmed!"}
                {!confirmation.alreadyRegistered && (
                  <Sparkles className="w-5 h-5 text-amber-500" />
                )}
              </h2>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                {confirmation.alreadyRegistered
                  ? "You are already on the roster. Show this QR pass at check-in."
                  : "Save or screenshot your QR entry pass below for attendance check-in."}
              </p>
            </div>

            <div className="bg-white p-4 rounded-2xl inline-block shadow-md border border-slate-100">
              <QRCodeSVG
                id="student-entry-qr"
                value={confirmation.participant.rollNumber}
                size={200}
                level="H"
                includeMargin={true}
              />
            </div>

            <div className="bg-slate-50 dark:bg-slate-800/60 rounded-xl p-4 text-left space-y-1.5 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-500">Name</span>
                <span className="font-semibold text-slate-900 dark:text-white">
                  {confirmation.participant.name}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Roll Number</span>
                <span className="font-mono font-semibold text-slate-900 dark:text-white">
                  {confirmation.participant.rollNumber}
                </span>
              </div>
              {confirmation.participant.branch && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Branch / Section</span>
                  <span className="font-medium text-slate-900 dark:text-white">
                    {confirmation.participant.branch}
                    {confirmation.participant.section
                      ? ` - Sec ${confirmation.participant.section}`
                      : ""}
                  </span>
                </div>
              )}
              {confirmation.participant.academicYear && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Year</span>
                  <span className="font-medium text-slate-900 dark:text-white">
                    {confirmation.participant.academicYear}
                  </span>
                </div>
              )}
            </div>

            <div className="flex flex-col sm:flex-row gap-3 pt-1">
              <button
                type="button"
                onClick={handleDownloadPass}
                className="flex-1 flex items-center justify-center gap-2 px-5 py-3 bg-gradient-to-r from-blue-600 to-blue-700 hover:from-blue-500 hover:to-blue-600 text-white rounded-xl font-semibold text-sm shadow-lg shadow-blue-500/20 transition-all"
              >
                <Download className="w-4 h-4" /> Download QR Pass
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmation(null);
                  setRollNumber("");
                  setName("");
                  setSection("");
                  if (event.allowedBranches.length !== 1) setBranch("");
                }}
                className="px-5 py-3 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-xl font-semibold text-sm transition-colors"
              >
                Register Another
              </button>
            </div>
          </div>
        ) : event.closedReason ? (
          /* Registration Closed Card */
          <div className="glass-panel rounded-2xl p-8 text-center space-y-3">
            <div className="w-12 h-12 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center mx-auto">
              <Lock className="w-6 h-6 text-slate-500" />
            </div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Registration Closed
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {event.closedReason}
            </p>
          </div>
        ) : (
          /* Registration Form */
          <form
            onSubmit={handleSubmit}
            className="glass-panel rounded-2xl p-6 sm:p-8 space-y-5"
          >
            <div className="flex items-center gap-2">
              <QrCode className="w-5 h-5 text-blue-600 dark:text-blue-400" />
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                Student Registration
              </h2>
            </div>

            {error && (
              <div className="p-3.5 bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 rounded-xl text-red-700 dark:text-red-300 text-sm flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-sm font-medium text-slate-700 dark:text-slate-300">
                Roll Number <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                required
                value={rollNumber}
                onChange={(e) => {
                  setRollNumber(e.target.value.toUpperCase());
                  setError("");
                }}
                placeholder="e.g. 23A81A0501"
                className="w-full px-4 py-3 border border-slate-300 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-900 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              {rollCheck && (
                <p
                  className={`text-xs font-medium ${
                    rollCheck.valid
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-amber-600 dark:text-amber-400"
                  }`}
                >
                  {rollCheck.valid
                    ? `✓ Valid Roll Number • ${rollCheck.label}`
                    : rollCheck.error}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label className="text-sm font-medium text-slate-700 dark:text-slate-300">
                Full Name <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setError("");
                }}
                placeholder="Enter your full name"
                className="w-full px-4 py-3 border border-slate-300 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  Branch{" "}
                  {event.allowedBranches.length > 0 && (
                    <span className="text-red-500">*</span>
                  )}
                </label>
                {event.allowedBranches.length > 0 ? (
                  <select
                    required
                    value={branch}
                    onChange={(e) => {
                      setBranch(e.target.value);
                      setError("");
                    }}
                    className="w-full px-4 py-3 border border-slate-300 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="">Select branch</option>
                    {event.allowedBranches.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={branch}
                    onChange={(e) => setBranch(e.target.value.toUpperCase())}
                    placeholder="e.g. CSE"
                    className="w-full px-4 py-3 border border-slate-300 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                )}
              </div>

              <div className="space-y-1.5">
                <label className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  Section
                </label>
                <input
                  type="text"
                  value={section}
                  onChange={(e) => setSection(e.target.value.toUpperCase())}
                  placeholder="e.g. A"
                  className="w-full px-4 py-3 border border-slate-300 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting || !rollNumber.trim() || !name.trim()}
              className="w-full flex items-center justify-center gap-2 px-6 py-3.5 bg-gradient-to-r from-blue-600 to-purple-600 hover:from-blue-500 hover:to-purple-500 text-white rounded-xl font-semibold text-sm shadow-lg shadow-blue-500/25 transition-all disabled:opacity-60"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" /> Registering...
                </>
              ) : (
                "Complete Registration"
              )}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
