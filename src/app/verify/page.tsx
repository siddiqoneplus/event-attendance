"use client";

import { Suspense, useEffect, useState, useSyncExternalStore } from "react";
import { useSearchParams } from "next/navigation";
import {
  Award,
  Search,
  ShieldCheck,
  ShieldAlert,
  Download,
  Calendar,
  MapPin,
  Clock,
  CheckCircle2,
  Copy,
  Check,
  Loader2,
  User,
  FileBadge2,
} from "lucide-react";
import { saveAs } from "file-saver";
import {
  type CertConfig,
  DEFAULT_CERT_CONFIG,
  loadImage,
  generateCertificateBlob,
} from "@/lib/certificateCanvas";

interface PublicParticipant {
  rollNumber: string;
  name: string;
  branch: string | null;
  section: string | null;
  academicYear: string | null;
}

interface PublicEventSummary {
  id: string;
  eventId: string;
  name: string;
  date: string;
  startTime: string;
  endTime: string;
  venue: string | null;
  status: string;
}

interface VerifiedRecord {
  attendanceId: string;
  attendanceTime: string;
  event: PublicEventSummary;
  certificateAvailable: boolean;
}

interface CertVerificationResult {
  attendanceId: string;
  attendanceTime: string;
  participant: PublicParticipant;
  event: PublicEventSummary;
  certificateAvailable: boolean;
}

function VerifyPortalContent() {
  const searchParams = useSearchParams();
  const initialCert = searchParams.get("cert") || "";
  const initialRoll = searchParams.get("roll") || "";

  const [mode, setMode] = useState<"roll" | "cert">(initialCert ? "cert" : "roll");
  const [query, setQuery] = useState(initialCert || initialRoll);
  const [loading, setLoading] = useState(Boolean(initialCert || initialRoll));
  const [error, setError] = useState("");
  const [notVerified, setNotVerified] = useState(false);

  const [certResult, setCertResult] = useState<CertVerificationResult | null>(null);
  const [rollResult, setRollResult] = useState<{
    participant: PublicParticipant;
    records: VerifiedRecord[];
  } | null>(null);

  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const origin = useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => ""
  );

  // Auto-run lookup if URL has ?cert=... or ?roll=...
  useEffect(() => {
    if (!initialCert && !initialRoll) return;
    let active = true;
    const url = initialCert
      ? `/api/public/verify?cert=${encodeURIComponent(initialCert)}`
      : `/api/public/verify?roll=${encodeURIComponent(initialRoll)}`;

    fetch(url)
      .then(async (res) => {
        const data = await res.json();
        if (!active) return;
        if (!res.ok) {
          if (initialCert) setNotVerified(true);
          setError(data.error || "Verification failed.");
          setLoading(false);
          return;
        }
        if (data.mode === "cert") {
          setCertResult(data.certificate);
        } else if (data.mode === "roll") {
          setRollResult({ participant: data.participant, records: data.records || [] });
        }
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setError("Network error while verifying. Please try again.");
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [initialCert, initialRoll]);

  const runLookup = async (targetMode: "roll" | "cert", rawValue: string) => {
    const trimmed = rawValue.trim();
    if (!trimmed) return;

    setLoading(true);
    setError("");
    setNotVerified(false);
    setCertResult(null);
    setRollResult(null);

    try {
      const param = targetMode === "cert"
        ? `cert=${encodeURIComponent(trimmed)}`
        : `roll=${encodeURIComponent(trimmed.toUpperCase())}`;

      const res = await fetch(`/api/public/verify?${param}`);
      const data = await res.json();

      if (!res.ok) {
        if (targetMode === "cert") setNotVerified(true);
        setError(data.error || "No matching records found.");
        return;
      }

      if (data.mode === "cert") {
        setCertResult(data.certificate);
      } else if (data.mode === "roll") {
        setRollResult({ participant: data.participant, records: data.records || [] });
      }
    } catch {
      setError("Network error. Please check your connection and try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    runLookup(mode, query);
  };

  const handleDownloadCertificate = async (attendanceId: string) => {
    setDownloadingId(attendanceId);
    setError("");
    try {
      const res = await fetch(
        `/api/public/verify/certificate?cert=${encodeURIComponent(attendanceId)}`
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Could not download certificate.");
        return;
      }

      const config: CertConfig = { ...DEFAULT_CERT_CONFIG, ...data.certConfig };
      if (!config.templateBase64) {
        setError("Certificate template is unavailable.");
        return;
      }

      const templateImg = await loadImage(config.templateBase64);
      const verifyUrl = origin
        ? `${origin}/verify?cert=${encodeURIComponent(attendanceId)}`
        : undefined;

      const blob = await generateCertificateBlob(
        {
          name: data.attendee.name,
          rollNumber: data.attendee.rollNumber,
          branch: data.attendee.branch,
          section: data.attendee.section,
          teamName: data.attendee.teamName,
        },
        config,
        templateImg,
        verifyUrl
      );

      const safeEvent = String(data.event?.eventId || "event").replace(/[^a-z0-9_-]/gi, "_");
      saveAs(blob, `${data.attendee.rollNumber}_${safeEvent}_certificate.png`);
    } catch {
      setError("Failed to generate certificate PNG. Please try again.");
    } finally {
      setDownloadingId(null);
    }
  };

  const handleCopyVerifyLink = async (attendanceId: string) => {
    const link = `${origin || ""}/verify?cert=${encodeURIComponent(attendanceId)}`;
    try {
      await navigator.clipboard.writeText(link);
      setCopiedId(attendanceId);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      setError("Could not copy verification link.");
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50/40 to-amber-50/30 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950 py-10 px-4">
      <div className="max-w-3xl mx-auto space-y-6 animate-fade-in">
        {/* Header */}
        <div className="text-center space-y-2">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-100/80 dark:bg-amber-900/30 text-amber-800 dark:text-amber-300 text-xs font-semibold">
            <Award className="w-3.5 h-3.5" />
            Smart Attendance • Public Portal
          </div>
          <h1 className="text-3xl font-bold text-slate-900 dark:text-white">
            Certificate Download &amp; Verification
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 max-w-xl mx-auto">
            Enter your Roll Number to download your earned event certificates, or verify an individual Certificate ID.
          </p>
        </div>

        {/* Search Card */}
        <div className="glass-panel rounded-2xl p-6 space-y-4">
          <div className="flex gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl w-fit">
            <button
              type="button"
              onClick={() => {
                setMode("roll");
                setError("");
                setNotVerified(false);
              }}
              className={`px-4 py-2 rounded-lg text-sm font-semibold transition-all ${
                mode === "roll"
                  ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow"
                  : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
              }`}
            >
              Student Roll Number
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("cert");
                setError("");
                setNotVerified(false);
              }}
              className={`px-4 py-2 rounded-lg text-sm font-semibold transition-all ${
                mode === "cert"
                  ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow"
                  : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
              }`}
            >
              Verify Certificate ID
            </button>
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                required
                value={query}
                onChange={(e) => {
                  setQuery(mode === "roll" ? e.target.value.toUpperCase() : e.target.value);
                  setError("");
                }}
                placeholder={
                  mode === "roll"
                    ? "Enter Roll Number (e.g. 23A81A0501)"
                    : "Enter Certificate ID (from QR or certificate)"
                }
                className="w-full pl-10 pr-4 py-3 border border-slate-300 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-900 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <button
              type="submit"
              disabled={loading || !query.trim()}
              className="px-6 py-3 bg-gradient-to-r from-blue-600 to-blue-700 hover:from-blue-500 hover:to-blue-600 text-white rounded-xl font-semibold text-sm shadow-lg shadow-blue-500/20 transition-all disabled:opacity-60 flex items-center justify-center gap-2 shrink-0"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" /> Checking...
                </>
              ) : mode === "roll" ? (
                "Find Certificates"
              ) : (
                "Verify Certificate"
              )}
            </button>
          </form>
        </div>

        {/* Error / Invalid Verification Banner */}
        {error && (
          <div
            className={`glass-panel rounded-2xl p-6 flex items-start gap-4 border-l-4 ${
              notVerified
                ? "border-l-red-500 bg-red-50/70 dark:bg-red-950/30"
                : "border-l-amber-500"
            }`}
          >
            <ShieldAlert
              className={`w-7 h-7 shrink-0 ${
                notVerified ? "text-red-600 dark:text-red-400" : "text-amber-500"
              }`}
            />
            <div>
              <h3 className="font-bold text-slate-900 dark:text-white">
                {notVerified ? "Certificate Not Verified" : "No Results Found"}
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">{error}</p>
            </div>
          </div>
        )}

        {/* Single Certificate Verification Result */}
        {certResult && (
          <div className="glass-panel rounded-2xl p-6 sm:p-8 space-y-6 border-t-4 border-t-emerald-500">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-emerald-100 dark:bg-emerald-900/40 flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-7 h-7 text-emerald-600 dark:text-emerald-400" />
                </div>
                <div>
                  <span className="text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                    Verified Authentic Record
                  </span>
                  <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                    {certResult.participant.name}
                  </h2>
                </div>
              </div>
              <span className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-mono text-slate-600 dark:text-slate-300 w-fit">
                ID: {certResult.attendanceId}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-slate-50 dark:bg-slate-800/50 rounded-xl p-4 text-sm">
              <div>
                <p className="text-xs text-slate-500">Roll Number</p>
                <p className="font-mono font-semibold text-slate-900 dark:text-white">
                  {certResult.participant.rollNumber}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Branch / Section</p>
                <p className="font-medium text-slate-900 dark:text-white">
                  {certResult.participant.branch || "—"}
                  {certResult.participant.section
                    ? ` • Sec ${certResult.participant.section}`
                    : ""}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Event</p>
                <p className="font-semibold text-slate-900 dark:text-white">
                  {certResult.event.name} ({certResult.event.eventId})
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Verified Check-In</p>
                <p className="font-medium text-slate-900 dark:text-white">
                  {new Date(certResult.attendanceTime).toLocaleString()}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-3">
              {certResult.certificateAvailable && (
                <button
                  type="button"
                  onClick={() => handleDownloadCertificate(certResult.attendanceId)}
                  disabled={downloadingId === certResult.attendanceId}
                  className="flex items-center gap-2 px-5 py-2.5 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-white rounded-xl text-sm font-semibold shadow-lg shadow-amber-500/20 transition-all disabled:opacity-60"
                >
                  {downloadingId === certResult.attendanceId ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" /> Generating PNG...
                    </>
                  ) : (
                    <>
                      <Download className="w-4 h-4" /> Download Certificate PNG
                    </>
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={() => handleCopyVerifyLink(certResult.attendanceId)}
                className="flex items-center gap-2 px-4 py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-sm font-semibold transition-colors"
              >
                {copiedId === certResult.attendanceId ? (
                  <>
                    <Check className="w-4 h-4 text-emerald-500" /> Copied Link
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4" /> Copy Verify Link
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  setMode("roll");
                  setQuery(certResult.participant.rollNumber);
                  runLookup("roll", certResult.participant.rollNumber);
                }}
                className="flex items-center gap-2 px-4 py-2.5 bg-blue-50 dark:bg-blue-900/20 hover:bg-blue-100 dark:hover:bg-blue-900/40 text-blue-700 dark:text-blue-300 rounded-xl text-sm font-semibold transition-colors"
              >
                View All Events for {certResult.participant.rollNumber}
              </button>
            </div>
          </div>
        )}

        {/* Roll Number Lookup Results */}
        {rollResult && (
          <div className="space-y-4">
            <div className="glass-panel rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-2xl bg-blue-100 dark:bg-blue-900/40 flex items-center justify-center shrink-0">
                  <User className="w-6 h-6 text-blue-600 dark:text-blue-400" />
                </div>
                <div>
                  <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                    {rollResult.participant.name}
                  </h2>
                  <p className="text-sm text-slate-500 dark:text-slate-400 font-mono">
                    {rollResult.participant.rollNumber}
                    {rollResult.participant.branch
                      ? ` • ${rollResult.participant.branch}`
                      : ""}
                    {rollResult.participant.section
                      ? ` - Sec ${rollResult.participant.section}`
                      : ""}
                    {rollResult.participant.academicYear
                      ? ` • ${rollResult.participant.academicYear}`
                      : ""}
                  </p>
                </div>
              </div>

              <div className="px-3.5 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-sm font-semibold flex items-center gap-2 w-fit">
                <CheckCircle2 className="w-4 h-4" />
                {rollResult.records.length} Verified{" "}
                {rollResult.records.length === 1 ? "Event" : "Events"}
              </div>
            </div>

            {rollResult.records.length === 0 ? (
              <div className="glass-panel rounded-2xl p-10 text-center text-slate-500">
                <FileBadge2 className="w-10 h-10 mx-auto mb-2 opacity-30" />
                <p>No verified event attendance found for this roll number yet.</p>
              </div>
            ) : (
              <div className="space-y-3">
                {rollResult.records.map((rec) => (
                  <div
                    key={rec.attendanceId}
                    className="glass-panel rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2 py-0.5 bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300 text-xs font-bold rounded">
                          {rec.event.eventId}
                        </span>
                        <span className="text-xs font-mono text-slate-400">
                          Cert ID: {rec.attendanceId}
                        </span>
                      </div>
                      <h3 className="font-bold text-slate-900 dark:text-white text-lg">
                        {rec.event.name}
                      </h3>
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                        <span className="flex items-center gap-1">
                          <Calendar className="w-3.5 h-3.5" /> {rec.event.date}
                        </span>
                        <span className="flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5" /> {rec.event.venue || "TBA"}
                        </span>
                        <span className="flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5" /> Checked in{" "}
                          {new Date(rec.attendanceTime).toLocaleString()}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleCopyVerifyLink(rec.attendanceId)}
                        className="flex items-center gap-1.5 px-3.5 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-semibold transition-colors"
                      >
                        {copiedId === rec.attendanceId ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-500" /> Copied
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" /> Verify Link
                          </>
                        )}
                      </button>

                      {rec.certificateAvailable ? (
                        <button
                          type="button"
                          onClick={() => handleDownloadCertificate(rec.attendanceId)}
                          disabled={downloadingId === rec.attendanceId}
                          className="flex items-center gap-1.5 px-4 py-2 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-white rounded-xl text-xs font-semibold shadow-md shadow-amber-500/20 transition-all disabled:opacity-60"
                        >
                          {downloadingId === rec.attendanceId ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" /> Generating...
                            </>
                          ) : (
                            <>
                              <Download className="w-3.5 h-3.5" /> Download Certificate
                            </>
                          )}
                        </button>
                      ) : (
                        <span className="px-3 py-2 bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-300 rounded-xl text-xs font-semibold">
                          Attendance Verified
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default function VerifyPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center">
          <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
        </div>
      }
    >
      <VerifyPortalContent />
    </Suspense>
  );
}
