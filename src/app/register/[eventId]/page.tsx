"use client";

import {
  Suspense,
  useEffect,
  useState,
  useMemo,
  useCallback,
  useSyncExternalStore,
} from "react";
import { useParams, useSearchParams } from "next/navigation";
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
  UserPlus,
  Trash2,
  Copy,
  Check,
  KeyRound,
  UsersRound,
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
  registrationMode: "INDIVIDUAL" | "TEAM" | "BOTH";
  minTeamSize: number;
  maxTeamSize: number;
  maxParticipants: number | null;
  maxTeams: number | null;
  allowedBranches: string[];
  registrationDeadline: string | null;
  registeredCount: number;
  teamCount: number;
  closedReason: string | null;
}

interface MemberFormRow {
  rollNumber: string;
  name: string;
  branch: string;
  section: string;
}

interface RegisteredParticipant {
  rollNumber: string;
  name: string;
  branch: string | null;
  section: string | null;
  academicYear: string | null;
  teamRole?: string;
}

interface TeamLookupInfo {
  id: string;
  name: string;
  joinCode: string;
  leaderRollNumber: string;
  memberCount: number;
  maxTeamSize: number;
  isFull: boolean;
  members: Array<{
    rollNumber: string;
    name: string;
    teamRole: string;
  }>;
}

type RegTab = "individual" | "team_full" | "team_open" | "team_join";

const emptyMember = (defaultBranch = ""): MemberFormRow => ({
  rollNumber: "",
  name: "",
  branch: defaultBranch,
  section: "",
});

function PublicRegisterContent() {
  const params = useParams();
  const searchParams = useSearchParams();
  const eventIdParam = String(params.eventId || "");
  const initialTeamCode = (searchParams.get("team") || "").trim().toUpperCase();

  const [event, setEvent] = useState<PublicEvent | null>(null);
  const [rollConfig, setRollConfig] = useState<RollNumberConfig>(DEFAULT_CONFIG);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  const [activeTab, setActiveTab] = useState<RegTab>(
    initialTeamCode ? "team_join" : "individual"
  );

  // Individual & Join/Open-leader single member fields
  const [singleMember, setSingleMember] = useState<MemberFormRow>(emptyMember());

  // Team fields (Option A & Option B)
  const [teamName, setTeamName] = useState("");
  const [teamMembers, setTeamMembers] = useState<MemberFormRow[]>([
    emptyMember(),
    emptyMember(),
  ]);

  // Option B join-team state
  const [joinCode, setJoinCode] = useState(initialTeamCode);
  const [teamPreview, setTeamPreview] = useState<TeamLookupInfo | null>(null);
  const [lookingUpTeam, setLookingUpTeam] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [confirmation, setConfirmation] = useState<{
    alreadyRegistered: boolean;
    message: string;
    team?: {
      name: string;
      joinCode: string;
      minTeamSize: number;
      maxTeamSize: number;
    };
    participants: RegisteredParticipant[];
  } | null>(null);

  const origin = useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => ""
  );

  const applyEventResponse = useCallback(
    (data: { event?: PublicEvent; rollNumberConfig?: RollNumberConfig }) => {
      if (data.event) {
        const ev = data.event;
        setEvent(ev);
        const defaultBranch =
          Array.isArray(ev.allowedBranches) && ev.allowedBranches.length === 1
            ? ev.allowedBranches[0]
            : "";

        setSingleMember((prev) =>
          prev.branch || !defaultBranch ? prev : { ...prev, branch: defaultBranch }
        );

        const initialCount = Math.max(1, ev.minTeamSize || 2);
        setTeamMembers((prev) => {
          if (prev.length >= initialCount) {
            return defaultBranch
              ? prev.map((m) => (m.branch ? m : { ...m, branch: defaultBranch }))
              : prev;
          }
          const next = [...prev];
          while (next.length < initialCount) {
            next.push(emptyMember(defaultBranch));
          }
          return next;
        });

        setActiveTab((prev) => {
          if (initialTeamCode && ev.registrationMode !== "INDIVIDUAL") {
            return "team_join";
          }
          if (ev.registrationMode === "TEAM" && prev === "individual") {
            return "team_full";
          }
          if (ev.registrationMode === "INDIVIDUAL" && prev !== "individual") {
            return "individual";
          }
          return prev;
        });
      }
      if (data.rollNumberConfig) {
        setRollConfig(data.rollNumberConfig);
      }
    },
    [initialTeamCode]
  );

  const refreshEventDetails = useCallback(async () => {
    try {
      const res = await fetch(
        `/api/public/register/${encodeURIComponent(eventIdParam)}`
      );
      if (res.status === 404) {
        setNotFound(true);
        return;
      }
      const data = await res.json();
      applyEventResponse(data);
    } catch {
      setError("Could not load event details. Please refresh and try again.");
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

    if (initialTeamCode) {
      fetch(
        `/api/public/register/${encodeURIComponent(eventIdParam)}/team?code=${encodeURIComponent(initialTeamCode)}`
      )
        .then(async (res) => {
          if (!active || !res.ok) return;
          const data = await res.json();
          if (active && data.team) setTeamPreview(data.team);
        })
        .catch(() => {
          /* ignore initial preview lookup errors */
        });
    }

    return () => {
      active = false;
    };
  }, [eventIdParam, initialTeamCode, applyEventResponse]);

  const singleRollCheck = useMemo(() => {
    if (!singleMember.rollNumber.trim()) return null;
    return calculateStudentYear(
      singleMember.rollNumber.trim().toUpperCase(),
      rollConfig
    );
  }, [singleMember.rollNumber, rollConfig]);

  const seatsRemaining =
    event && event.maxParticipants !== null
      ? Math.max(0, event.maxParticipants - event.registeredCount)
      : null;

  const teamsRemaining =
    event && event.maxTeams !== null
      ? Math.max(0, event.maxTeams - event.teamCount)
      : null;

  const handleLookupTeam = async () => {
    const code = joinCode.trim().toUpperCase();
    if (!code) return;
    setLookingUpTeam(true);
    setError("");
    setTeamPreview(null);
    try {
      const res = await fetch(
        `/api/public/register/${encodeURIComponent(eventIdParam)}/team?code=${encodeURIComponent(code)}`
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Team not found.");
        return;
      }
      setTeamPreview(data.team);
    } catch {
      setError("Could not look up team. Please try again.");
    } finally {
      setLookingUpTeam(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!event) return;
    setError("");
    setSubmitting(true);

    try {
      let payload: Record<string, unknown>;

      if (activeTab === "individual") {
        payload = {
          action: "individual",
          ...singleMember,
        };
      } else if (activeTab === "team_full") {
        payload = {
          action: "create_team",
          createOpenTeam: false,
          teamName,
          members: teamMembers,
        };
      } else if (activeTab === "team_open") {
        payload = {
          action: "create_team",
          createOpenTeam: true,
          teamName,
          members: [singleMember],
        };
      } else {
        payload = {
          action: "join_team",
          joinCode,
          ...singleMember,
        };
      }

      const res = await fetch(
        `/api/public/register/${encodeURIComponent(eventIdParam)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );
      const data = await res.json();

      if (!res.ok) {
        setError(data.error || "Registration failed. Please check your details.");
        return;
      }

      if (data.mode === "team") {
        setConfirmation({
          alreadyRegistered: false,
          message: data.message || "Team registration confirmed!",
          team: data.team,
          participants: data.members || [],
        });
      } else {
        setConfirmation({
          alreadyRegistered: Boolean(data.alreadyRegistered),
          message: data.message || "Registration confirmed!",
          team: data.team,
          participants: data.participant ? [data.participant] : [],
        });
      }

      await refreshEventDetails();
    } catch {
      setError("Network error. Please check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadPass = (participant: RegisteredParticipant) => {
    const svg = document.getElementById(`student-entry-qr-${participant.rollNumber}`);
    if (!svg) return;
    const svgData = new XMLSerializer().serializeToString(svg);
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    const img = new Image();
    img.onload = () => {
      canvas.width = 520;
      canvas.height = 620;
      if (ctx) {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 60, 35, 400, 400);
        ctx.fillStyle = "#0f172a";
        ctx.font = "bold 24px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(participant.name, 260, 470);
        ctx.fillStyle = "#475569";
        ctx.font = "20px monospace";
        ctx.fillText(participant.rollNumber, 260, 505);
        if (confirmation?.team) {
          ctx.fillStyle = "#2563eb";
          ctx.font = "bold 17px sans-serif";
          ctx.fillText(`Team: ${confirmation.team.name}`, 260, 540);
        }
        if (event) {
          ctx.fillStyle = "#64748b";
          ctx.font = "15px sans-serif";
          ctx.fillText(`${event.name} (${event.eventId})`, 260, 575);
        }
      }
      const pngUrl = canvas.toDataURL("image/png");
      const a = document.createElement("a");
      a.href = pngUrl;
      a.download = `${participant.rollNumber}_${event?.eventId || "pass"}.png`;
      a.click();
    };
    img.src =
      "data:image/svg+xml;base64," + btoa(unescape(encodeURIComponent(svgData)));
  };

  const handleCopyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      setError("Could not copy to clipboard.");
    }
  };

  const defaultBranch =
    event && event.allowedBranches.length === 1 ? event.allowedBranches[0] : "";

  const availableTabs: Array<{ id: RegTab; label: string }> = useMemo(() => {
    if (!event) return [];
    if (event.registrationMode === "INDIVIDUAL") {
      return [{ id: "individual", label: "Individual" }];
    }
    if (event.registrationMode === "TEAM") {
      return [
        { id: "team_full", label: "Register Team" },
        { id: "team_open", label: "Open Team & Invite" },
        { id: "team_join", label: "Join via Code" },
      ];
    }
    return [
      { id: "individual", label: "Individual" },
      { id: "team_full", label: "Register Team" },
      { id: "team_open", label: "Open Team" },
      { id: "team_join", label: "Join Code" },
    ];
  }, [event]);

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

  const teamInviteUrl =
    confirmation?.team && origin
      ? `${origin}/register/${event.eventId}?team=${confirmation.team.joinCode}`
      : confirmation?.team
      ? `/register/${event.eventId}?team=${confirmation.team.joinCode}`
      : "";

  const canInviteMore =
    confirmation?.team &&
    confirmation.participants.length < confirmation.team.maxTeamSize;

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50/40 to-purple-50/40 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950 py-10 px-4">
      <div className="max-w-2xl mx-auto space-y-6 animate-fade-in">
        <div className="text-center">
          <p className="text-xs font-semibold uppercase tracking-widest text-blue-600 dark:text-blue-400">
            Smart Attendance • Event Registration
          </p>
        </div>

        {/* Event Info Card */}
        <div className="glass-panel rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-1 bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300 text-xs font-bold rounded-md">
                {event.eventId}
              </span>
              {event.registrationMode !== "INDIVIDUAL" && (
                <span className="px-2.5 py-1 bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300 text-xs font-semibold rounded-md flex items-center gap-1">
                  <UsersRound className="w-3.5 h-3.5" />
                  Teams ({event.minTeamSize}–{event.maxTeamSize} members)
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {teamsRemaining !== null &&
                event.registrationMode !== "INDIVIDUAL" &&
                !event.closedReason && (
                  <span className="px-2.5 py-1 text-xs font-semibold rounded-md bg-purple-50 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300">
                    {teamsRemaining} {teamsRemaining === 1 ? "team" : "teams"} left
                  </span>
                )}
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

        {/* Confirmation Screen */}
        {confirmation ? (
          <div className="glass-panel rounded-2xl p-6 sm:p-8 space-y-6 border-t-4 border-t-emerald-500">
            <div className="text-center space-y-2">
              <div className="w-14 h-14 rounded-full bg-emerald-100 dark:bg-emerald-900/30 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-8 h-8 text-emerald-600 dark:text-emerald-400" />
              </div>
              <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center justify-center gap-2">
                {confirmation.alreadyRegistered
                  ? "Already Registered"
                  : confirmation.message}
                {!confirmation.alreadyRegistered && (
                  <Sparkles className="w-5 h-5 text-amber-500" />
                )}
              </h2>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Save or download each QR entry pass below for attendance check-in at the venue.
              </p>
            </div>

            {/* Team Summary & Invite Code Banner */}
            {confirmation.team && (
              <div className="p-4 rounded-xl bg-blue-50/80 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold uppercase text-blue-600 dark:text-blue-400">
                      Team Registered
                    </p>
                    <p className="text-lg font-bold text-slate-900 dark:text-white">
                      {confirmation.team.name}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-slate-500">Team Invite Code</p>
                    <button
                      type="button"
                      onClick={() =>
                        handleCopyText("code", confirmation.team!.joinCode)
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1 bg-white dark:bg-slate-800 border border-blue-200 dark:border-blue-700 rounded-lg font-mono font-bold text-sm text-blue-700 dark:text-blue-300"
                    >
                      {confirmation.team.joinCode}
                      {copiedKey === "code" ? (
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                {canInviteMore && (
                  <div className="pt-2 border-t border-blue-200/70 dark:border-blue-800/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      Share this invite link with teammates so they can join your team (up to{" "}
                      {confirmation.team.maxTeamSize} members):
                    </p>
                    <button
                      type="button"
                      onClick={() => handleCopyText("inviteUrl", teamInviteUrl)}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold shrink-0"
                    >
                      {copiedKey === "inviteUrl" ? (
                        <>
                          <Check className="w-3.5 h-3.5" /> Link Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" /> Copy Invite Link
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* QR Entry Passes */}
            <div
              className={`grid gap-4 ${
                confirmation.participants.length > 1
                  ? "grid-cols-1 sm:grid-cols-2"
                  : "grid-cols-1 max-w-sm mx-auto"
              }`}
            >
              {confirmation.participants.map((p) => (
                <div
                  key={p.rollNumber}
                  className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-2xl p-4 flex flex-col items-center text-center space-y-3"
                >
                  <div className="bg-white p-3 rounded-xl shadow-sm border border-slate-100">
                    <QRCodeSVG
                      id={`student-entry-qr-${p.rollNumber}`}
                      value={p.rollNumber}
                      size={165}
                      level="H"
                      includeMargin={true}
                    />
                  </div>
                  <div className="w-full space-y-0.5">
                    <div className="flex items-center justify-center gap-1.5">
                      <p className="font-bold text-slate-900 dark:text-white truncate">
                        {p.name}
                      </p>
                      {p.teamRole && (
                        <span className="px-1.5 py-0.5 bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 rounded text-[10px] font-bold">
                          {p.teamRole}
                        </span>
                      )}
                    </div>
                    <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                      {p.rollNumber}
                      {p.branch ? ` • ${p.branch}` : ""}
                      {p.section ? `-${p.section}` : ""}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDownloadPass(p)}
                    className="w-full flex items-center justify-center gap-1.5 px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" /> Download QR Pass
                  </button>
                </div>
              ))}
            </div>

            <div className="flex justify-center pt-1">
              <button
                type="button"
                onClick={() => {
                  setConfirmation(null);
                  setSingleMember(emptyMember(defaultBranch));
                  setTeamName("");
                  setTeamMembers(
                    Array.from({ length: Math.max(1, event.minTeamSize || 2) }, () =>
                      emptyMember(defaultBranch)
                    )
                  );
                }}
                className="px-5 py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-xl font-semibold text-sm transition-colors"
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
            {/* Mode Switcher Tabs */}
            {availableTabs.length > 1 && (
              <div className="flex flex-wrap gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
                {availableTabs.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(t.id);
                      setError("");
                    }}
                    className={`flex-1 min-w-fit px-3 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-all ${
                      activeTab === t.id
                        ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow"
                        : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            )}

            <div className="flex items-center gap-2">
              {activeTab === "individual" ? (
                <QrCode className="w-5 h-5 text-blue-600 dark:text-blue-400" />
              ) : activeTab === "team_join" ? (
                <KeyRound className="w-5 h-5 text-purple-600 dark:text-purple-400" />
              ) : (
                <UsersRound className="w-5 h-5 text-blue-600 dark:text-blue-400" />
              )}
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                {activeTab === "individual"
                  ? "Student Registration"
                  : activeTab === "team_full"
                  ? "Register Full Team"
                  : activeTab === "team_open"
                  ? "Create Team & Get Invite Link"
                  : "Join Existing Team"}
              </h2>
            </div>

            {error && (
              <div className="p-3.5 bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 rounded-xl text-red-700 dark:text-red-300 text-sm flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {/* Join Code Lookup (Option B Teammate) */}
            {activeTab === "team_join" && (
              <div className="space-y-3">
                <label className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  Team Invite Code <span className="text-red-500">*</span>
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    required
                    value={joinCode}
                    onChange={(e) => {
                      setJoinCode(e.target.value.toUpperCase());
                      setTeamPreview(null);
                      setError("");
                    }}
                    placeholder="e.g. A7K9P2"
                    className="flex-1 px-4 py-3 border border-slate-300 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-900 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <button
                    type="button"
                    onClick={handleLookupTeam}
                    disabled={lookingUpTeam || !joinCode.trim()}
                    className="px-4 py-3 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 text-white rounded-xl text-xs sm:text-sm font-semibold transition-colors disabled:opacity-60"
                  >
                    {lookingUpTeam ? "Checking..." : "Find Team"}
                  </button>
                </div>

                {teamPreview && (
                  <div className="p-3.5 rounded-xl bg-blue-50/70 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 text-sm space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-900 dark:text-white">
                        {teamPreview.name}
                      </span>
                      <span
                        className={`text-xs font-semibold px-2 py-0.5 rounded ${
                          teamPreview.isFull
                            ? "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300"
                            : "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300"
                        }`}
                      >
                        {teamPreview.memberCount}/{teamPreview.maxTeamSize} members
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Current members:{" "}
                      {teamPreview.members
                        .map((m) => `${m.name} (${m.rollNumber})`)
                        .join(", ")}
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Team Name (Option A & Option B Leader) */}
            {(activeTab === "team_full" || activeTab === "team_open") && (
              <div className="space-y-1.5">
                <label className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  Team Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  maxLength={60}
                  value={teamName}
                  onChange={(e) => {
                    setTeamName(e.target.value);
                    setError("");
                  }}
                  placeholder="e.g. Byte Builders"
                  className="w-full px-4 py-3 border border-slate-300 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                {activeTab === "team_open" && (
                  <p className="text-xs text-slate-400">
                    Enter your own details below as Team Leader. After submitting, you&apos;ll get an invite link for up to {event.maxTeamSize - 1} teammates.
                  </p>
                )}
              </div>
            )}

            {/* Single Student Fields (Individual, Open-Team Leader, or Join-Team Member) */}
            {activeTab !== "team_full" && (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-sm font-medium text-slate-700 dark:text-slate-300">
                    {activeTab === "team_open" ? "Team Leader Roll Number" : "Roll Number"}{" "}
                    <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={singleMember.rollNumber}
                    onChange={(e) => {
                      setSingleMember({
                        ...singleMember,
                        rollNumber: e.target.value.toUpperCase(),
                      });
                      setError("");
                    }}
                    placeholder="e.g. 23A81A0501"
                    className="w-full px-4 py-3 border border-slate-300 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-900 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  {singleRollCheck && (
                    <p
                      className={`text-xs font-medium ${
                        singleRollCheck.valid
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-amber-600 dark:text-amber-400"
                      }`}
                    >
                      {singleRollCheck.valid
                        ? `✓ Valid Roll Number • ${singleRollCheck.label}`
                        : singleRollCheck.error}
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
                    value={singleMember.name}
                    onChange={(e) => {
                      setSingleMember({ ...singleMember, name: e.target.value });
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
                        value={singleMember.branch}
                        onChange={(e) => {
                          setSingleMember({ ...singleMember, branch: e.target.value });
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
                        value={singleMember.branch}
                        onChange={(e) =>
                          setSingleMember({
                            ...singleMember,
                            branch: e.target.value.toUpperCase(),
                          })
                        }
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
                      value={singleMember.section}
                      onChange={(e) =>
                        setSingleMember({
                          ...singleMember,
                          section: e.target.value.toUpperCase(),
                        })
                      }
                      placeholder="e.g. A"
                      className="w-full px-4 py-3 border border-slate-300 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Full Team Roster Rows (Option A) */}
            {activeTab === "team_full" && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-slate-700 dark:text-slate-300">
                    Team Members ({teamMembers.length} / {event.maxTeamSize})
                  </span>
                  {teamMembers.length < event.maxTeamSize && (
                    <button
                      type="button"
                      onClick={() =>
                        setTeamMembers((prev) => [...prev, emptyMember(defaultBranch)])
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 hover:bg-blue-100 rounded-lg text-xs font-semibold transition-colors"
                    >
                      <UserPlus className="w-3.5 h-3.5" /> Add Teammate
                    </button>
                  )}
                </div>

                <div className="space-y-3">
                  {teamMembers.map((member, idx) => {
                    const check = member.rollNumber.trim()
                      ? calculateStudentYear(
                          member.rollNumber.trim().toUpperCase(),
                          rollConfig
                        )
                      : null;

                    return (
                      <div
                        key={idx}
                        className="p-4 rounded-xl bg-slate-50/80 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-3"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                            {idx === 0 ? "Member 1 (Team Leader)" : `Member ${idx + 1}`}
                          </span>
                          {idx >= event.minTeamSize && (
                            <button
                              type="button"
                              onClick={() =>
                                setTeamMembers((prev) =>
                                  prev.filter((_, itemIdx) => itemIdx !== idx)
                                )
                              }
                              className="text-red-500 hover:text-red-600 p-1 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20"
                              title="Remove teammate"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div className="space-y-1">
                            <input
                              type="text"
                              required
                              value={member.rollNumber}
                              onChange={(e) => {
                                const val = e.target.value.toUpperCase();
                                setTeamMembers((prev) =>
                                  prev.map((m, i) =>
                                    i === idx ? { ...m, rollNumber: val } : m
                                  )
                                );
                                setError("");
                              }}
                              placeholder="Roll Number *"
                              className="w-full px-3 py-2.5 border border-slate-300 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-900 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                            />
                            {check && (
                              <p
                                className={`text-[11px] font-medium ${
                                  check.valid
                                    ? "text-emerald-600 dark:text-emerald-400"
                                    : "text-amber-600 dark:text-amber-400"
                                }`}
                              >
                                {check.valid ? `✓ ${check.label}` : check.error}
                              </p>
                            )}
                          </div>

                          <input
                            type="text"
                            required
                            value={member.name}
                            onChange={(e) => {
                              const val = e.target.value;
                              setTeamMembers((prev) =>
                                prev.map((m, i) => (i === idx ? { ...m, name: val } : m))
                              );
                              setError("");
                            }}
                            placeholder="Full Name *"
                            className="w-full px-3 py-2.5 border border-slate-300 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 h-fit"
                          />

                          {event.allowedBranches.length > 0 ? (
                            <select
                              required
                              value={member.branch}
                              onChange={(e) => {
                                const val = e.target.value;
                                setTeamMembers((prev) =>
                                  prev.map((m, i) =>
                                    i === idx ? { ...m, branch: val } : m
                                  )
                                );
                                setError("");
                              }}
                              className="w-full px-3 py-2.5 border border-slate-300 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                            >
                              <option value="">Select branch *</option>
                              {event.allowedBranches.map((b) => (
                                <option key={b} value={b}>
                                  {b}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <input
                              type="text"
                              value={member.branch}
                              onChange={(e) => {
                                const val = e.target.value.toUpperCase();
                                setTeamMembers((prev) =>
                                  prev.map((m, i) =>
                                    i === idx ? { ...m, branch: val } : m
                                  )
                                );
                              }}
                              placeholder="Branch (e.g. CSE)"
                              className="w-full px-3 py-2.5 border border-slate-300 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                            />
                          )}

                          <input
                            type="text"
                            value={member.section}
                            onChange={(e) => {
                              const val = e.target.value.toUpperCase();
                              setTeamMembers((prev) =>
                                prev.map((m, i) =>
                                  i === idx ? { ...m, section: val } : m
                                )
                              );
                            }}
                            placeholder="Section (e.g. A)"
                            className="w-full px-3 py-2.5 border border-slate-300 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full flex items-center justify-center gap-2 px-6 py-3.5 bg-gradient-to-r from-blue-600 to-purple-600 hover:from-blue-500 hover:to-purple-500 text-white rounded-xl font-semibold text-sm shadow-lg shadow-blue-500/25 transition-all disabled:opacity-60"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" /> Submitting...
                </>
              ) : activeTab === "team_full" ? (
                `Register Team (${teamMembers.length} Members)`
              ) : activeTab === "team_open" ? (
                "Create Team & Get Invite Link"
              ) : activeTab === "team_join" ? (
                "Join Team"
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

export default function PublicRegisterPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center">
          <Loader2 className="w-10 h-10 text-blue-600 animate-spin" />
        </div>
      }
    >
      <PublicRegisterContent />
    </Suspense>
  );
}
