"use client";

import { useEffect, useState, useCallback, useMemo, useSyncExternalStore } from "react";
import { useParams, useRouter } from "next/navigation";
import ExcelUploader from "@/components/ExcelUploader";
import { Calendar, MapPin, Activity, QrCode, UserPlus, X, Loader2, StopCircle, CheckCircle2, Award, Trash2, AlertTriangle, Search, SlidersHorizontal, Clock, Zap, BellOff, Link2, Copy, Check, ExternalLink, Download, Users, UsersRound, Crown, UserMinus, Pencil, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";

interface EventData {
  id: string;
  eventId: string;
  name: string;
  date: string;
  startTime: string;
  endTime: string;
  venue: string | null;
  status: string;
  scheduledActivateAt?: string | null;
  scheduledDeactivateAt?: string | null;
  registrationOpen?: boolean;
  registrationMode?: string;
  minTeamSize?: number;
  maxTeamSize?: number;
  maxParticipants?: number | null;
  maxTeams?: number | null;
  allowedBranches?: string[];
  registrationDeadline?: string | null;
  _count?: { participants: number; attendance: number; teams?: number };
}

interface ParticipantData {
  id: string;
  rollNumber: string;
  name: string;
  branch: string | null;
  section: string | null;
  teamId?: string | null;
  teamName?: string | null;
  teamRole?: string | null;
  attended?: boolean;
  attendanceTime?: string | null;
}

interface TeamMemberData {
  linkId: string;
  id: string;
  rollNumber: string;
  name: string;
  branch: string | null;
  section: string | null;
  teamRole: string;
  attended: boolean;
}

interface TeamData {
  id: string;
  name: string;
  joinCode: string;
  leaderRollNumber: string;
  createdAt: string;
  members: TeamMemberData[];
}

interface VolunteerAssignment {
  id: string;
  userId: string;
  gateName: string | null;
  assignedAt: string;
  user: {
    id: string;
    name: string;
    username: string;
    role: string;
    status: string;
  };
}

interface StaffOption {
  id: string;
  name: string;
  username: string;
  role: string;
}

export default function EventDetails() {
  const params = useParams();
  const router = useRouter();
  const [event, setEvent] = useState<EventData | null>(null);
  const [participants, setParticipants] = useState<ParticipantData[]>([]);
  const [activeTab, setActiveTab] = useState("overview");

  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [addingParticipant, setAddingParticipant] = useState(false);
  const [stoppingEvent, setStoppingEvent] = useState(false);
  const [deletingEvent, setDeletingEvent] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [modalError, setModalError] = useState("");
  const [modalSuccess, setModalSuccess] = useState("");
  const [newParticipant, setNewParticipant] = useState({ rollNumber: "", name: "", branch: "", section: "" });

  // Scheduling state
  const [schedActivate, setSchedActivate] = useState("");
  const [schedDeactivate, setSchedDeactivate] = useState("");
  const [schedSaving, setSchedSaving] = useState(false);
  const [schedMsg, setSchedMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [schedTriggering, setSchedTriggering] = useState(false);

  // Self-registration state
  const [regOpen, setRegOpen] = useState(false);
  const [regMode, setRegMode] = useState<"INDIVIDUAL" | "TEAM" | "BOTH">("INDIVIDUAL");
  const [regMinTeam, setRegMinTeam] = useState("2");
  const [regMaxTeam, setRegMaxTeam] = useState("4");
  const [regMax, setRegMax] = useState("");
  const [regMaxTeams, setRegMaxTeams] = useState("");
  const [regBranchesText, setRegBranchesText] = useState("");
  const [regDeadline, setRegDeadline] = useState("");
  const [regSaving, setRegSaving] = useState(false);
  const [regMsg, setRegMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const origin = useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => ""
  );

  // Search & filter state
  const [search, setSearch] = useState("");
  const [filterBranch, setFilterBranch] = useState("");
  const [filterSection, setFilterSection] = useState("");
  const [filterTeam, setFilterTeam] = useState("");
  const [filterAttendance, setFilterAttendance] = useState<"" | "PRESENT" | "ABSENT">("");

  // Manual attendance & removal state
  const [togglingAttendanceId, setTogglingAttendanceId] = useState<string | null>(null);
  const [removingParticipantId, setRemovingParticipantId] = useState<string | null>(null);
  const [actionBanner, setActionBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Teams management state
  const [eventTeams, setEventTeams] = useState<TeamData[]>([]);
  const [editingTeam, setEditingTeam] = useState<TeamData | null>(null);
  const [editTeamName, setEditTeamName] = useState("");
  const [addMemberId, setAddMemberId] = useState("");
  const [teamBusy, setTeamBusy] = useState(false);
  const [teamModalError, setTeamModalError] = useState("");

  // Volunteers & Gates state
  const [restrictVolunteers, setRestrictVolunteers] = useState(false);
  const [volunteers, setVolunteers] = useState<VolunteerAssignment[]>([]);
  const [availableUsers, setAvailableUsers] = useState<StaffOption[]>([]);
  const [selectedVolunteerId, setSelectedVolunteerId] = useState("");
  const [gateNameInput, setGateNameInput] = useState("");
  const [volunteerBusy, setVolunteerBusy] = useState(false);
  const [volunteerMsg, setVolunteerMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Derived unique values for filter dropdowns
  const branches = useMemo(() => [...new Set(participants.map(p => p.branch).filter(Boolean))].sort() as string[], [participants]);
  const sections = useMemo(() => [...new Set(participants.map(p => p.section).filter(Boolean))].sort() as string[], [participants]);
  const teams = useMemo(() => [...new Set(participants.map(p => p.teamName).filter(Boolean))].sort() as string[], [participants]);
  const unassignedParticipants = useMemo(
    () => participants.filter(p => !p.teamId),
    [participants]
  );

  // Filtered participants
  const filteredParticipants = useMemo(() => {
    const q = search.toLowerCase().trim();
    return participants.filter(p => {
      const matchSearch =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.rollNumber.toLowerCase().includes(q) ||
        (p.teamName ? p.teamName.toLowerCase().includes(q) : false);
      const matchBranch = !filterBranch || p.branch === filterBranch;
      const matchSection = !filterSection || p.section === filterSection;
      const matchTeam = !filterTeam || p.teamName === filterTeam;
      const matchAttendance =
        !filterAttendance ||
        (filterAttendance === "PRESENT" ? Boolean(p.attended) : !p.attended);
      return matchSearch && matchBranch && matchSection && matchTeam && matchAttendance;
    });
  }, [participants, search, filterBranch, filterSection, filterTeam, filterAttendance]);

  const fetchEvent = useCallback(async () => {
    const res = await fetch(`/api/admin/events/${params.id}`);
    const data = await res.json();
    if (data.event) {
      setEvent(data.event);
      // Pre-fill scheduling inputs from saved values
      const toLocal = (iso: string | null | undefined) => {
        if (!iso) return "";
        // Convert UTC ISO to local datetime-local string
        const d = new Date(iso);
        const pad = (n: number) => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
      };
      setSchedActivate(toLocal(data.event.scheduledActivateAt));
      setSchedDeactivate(toLocal(data.event.scheduledDeactivateAt));
      setRegOpen(Boolean(data.event.registrationOpen));
      setRegMode(
        data.event.registrationMode === "TEAM" || data.event.registrationMode === "BOTH"
          ? data.event.registrationMode
          : "INDIVIDUAL"
      );
      setRegMinTeam(String(data.event.minTeamSize ?? 2));
      setRegMaxTeam(String(data.event.maxTeamSize ?? 4));
      setRegMax(data.event.maxParticipants ? String(data.event.maxParticipants) : "");
      setRegMaxTeams(data.event.maxTeams ? String(data.event.maxTeams) : "");
      setRegBranchesText(Array.isArray(data.event.allowedBranches) ? data.event.allowedBranches.join(", ") : "");
      setRegDeadline(toLocal(data.event.registrationDeadline));
    }
  }, [params.id]);

  const fetchParticipants = useCallback(async () => {
    const res = await fetch(`/api/admin/events/${params.id}/participants`);
    const data = await res.json();
    if (data.participants) setParticipants(data.participants);
  }, [params.id]);

  const fetchTeams = useCallback(async () => {
    const res = await fetch(`/api/admin/events/${params.id}/teams`);
    const data = await res.json();
    if (data.teams) {
      setEventTeams(data.teams);
      setEditingTeam(prev =>
        prev ? data.teams.find((t: TeamData) => t.id === prev.id) || null : null
      );
    }
  }, [params.id]);

  const fetchVolunteers = useCallback(async () => {
    const res = await fetch(`/api/admin/events/${params.id}/volunteers`);
    const data = await res.json();
    if (res.ok) {
      setRestrictVolunteers(Boolean(data.restrictVolunteers));
      if (Array.isArray(data.volunteers)) setVolunteers(data.volunteers);
      if (Array.isArray(data.availableUsers)) setAvailableUsers(data.availableUsers);
    }
  }, [params.id]);

  const handleSaveSchedule = async () => {
    setSchedSaving(true);
    setSchedMsg(null);
    try {
      const res = await fetch(`/api/admin/events/${params.id}/schedule`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scheduledActivateAt: schedActivate ? new Date(schedActivate).toISOString() : null,
          scheduledDeactivateAt: schedDeactivate ? new Date(schedDeactivate).toISOString() : null,
        }),
      });
      if (res.ok) {
        setSchedMsg({ type: 'ok', text: 'Schedule saved! The server will auto-transition this event.' });
        await fetchEvent();
      } else {
        const d = await res.json();
        setSchedMsg({ type: 'err', text: d.error || 'Failed to save schedule.' });
      }
    } catch {
      setSchedMsg({ type: 'err', text: 'Network error. Please try again.' });
    } finally {
      setSchedSaving(false);
    }
  };

  const handleClearSchedule = async () => {
    setSchedSaving(true);
    setSchedMsg(null);
    try {
      await fetch(`/api/admin/events/${params.id}/schedule`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scheduledActivateAt: null, scheduledDeactivateAt: null }),
      });
      setSchedActivate("");
      setSchedDeactivate("");
      setSchedMsg({ type: 'ok', text: 'Schedule cleared.' });
      await fetchEvent();
    } catch {
      setSchedMsg({ type: 'err', text: 'Failed to clear schedule.' });
    } finally {
      setSchedSaving(false);
    }
  };

  const handleManualTrigger = async () => {
    setSchedTriggering(true);
    setSchedMsg(null);
    try {
      const res = await fetch('/api/cron/schedule-events');
      const data = await res.json();
      const a = data.activated?.length ?? 0;
      const d = data.deactivated?.length ?? 0;
      setSchedMsg({ type: 'ok', text: `Scheduler ran: ${a} activated, ${d} completed.` });
      await fetchEvent();
    } catch {
      setSchedMsg({ type: 'err', text: 'Failed to trigger scheduler.' });
    } finally {
      setSchedTriggering(false);
    }
  };

  const handleSaveRegistration = async () => {
    setRegSaving(true);
    setRegMsg(null);
    try {
      const allowedBranches = regBranchesText
        .split(",")
        .map(b => b.trim().toUpperCase())
        .filter(Boolean);

      const res = await fetch(`/api/admin/events/${params.id}/registration`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          registrationOpen: regOpen,
          registrationMode: regMode,
          minTeamSize: Number(regMinTeam) || 2,
          maxTeamSize: Number(regMaxTeam) || 4,
          maxParticipants: regMax.trim() ? Number(regMax.trim()) : null,
          maxTeams: regMaxTeams.trim() ? Number(regMaxTeams.trim()) : null,
          allowedBranches,
          registrationDeadline: regDeadline ? new Date(regDeadline).toISOString() : null,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setRegMsg({
          type: 'ok',
          text: regOpen
            ? 'Self-registration saved and is now OPEN via your shareable link.'
            : 'Self-registration settings saved (currently closed).',
        });
        await fetchEvent();
      } else {
        setRegMsg({ type: 'err', text: data.error || 'Failed to save self-registration settings.' });
      }
    } catch {
      setRegMsg({ type: 'err', text: 'Network error. Please try again.' });
    } finally {
      setRegSaving(false);
    }
  };

  const getRegisterPath = () => `/register/${event?.eventId || params.id}`;
  const getRegisterUrl = () => (origin ? `${origin}${getRegisterPath()}` : getRegisterPath());

  const handleCopyRegLink = async () => {
    try {
      await navigator.clipboard.writeText(getRegisterUrl());
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      setRegMsg({ type: 'err', text: 'Could not copy to clipboard.' });
    }
  };

  const handleDownloadRegQr = () => {
    const svg = document.getElementById('reg-poster-qr');
    if (!svg) return;
    const svgData = new XMLSerializer().serializeToString(svg);
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    const img = new Image();
    img.onload = () => {
      canvas.width = 512;
      canvas.height = 512;
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 24, 24, 464, 464);
      }
      const pngUrl = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = pngUrl;
      a.download = `${event?.eventId || 'event'}_registration_qr.png`;
      a.click();
    };
    img.src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svgData)));
  };

  const handleStopEvent = async () => {
    if (!confirm(`Stop "${event?.name}"? Employees will no longer see this event.`)) return;
    setStoppingEvent(true);
    try {
      const res = await fetch(`/api/admin/events/${params.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'COMPLETED' })
      });
      if (res.ok) {
        await fetchEvent();
      }
    } finally {
      setStoppingEvent(false);
    }
  };

  const handleDeleteEvent = async () => {
    setDeletingEvent(true);
    try {
      const res = await fetch(`/api/admin/events/${params.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Failed to delete event');
      router.push('/admin/events');
    } catch {
      setDeletingEvent(false);
      setShowDeleteModal(false);
    }
  };

  const handleAddParticipant = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddingParticipant(true);
    setModalError("");
    setModalSuccess("");
    try {
      const res = await fetch(`/api/admin/events/${params.id}/participants`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ 
          participants: [{
            rollNumber: newParticipant.rollNumber.trim().toUpperCase(),
            name: newParticipant.name.trim(),
            branch: newParticipant.branch.trim() || null,
            section: newParticipant.section.trim() || null
          }] 
        })
      });
      const data = await res.json();
      if (res.ok) {
        if (data.addedCount === 0) {
          setModalError(`"${newParticipant.rollNumber.trim().toUpperCase()}" is already registered for this event.`);
        } else {
          setModalSuccess(`✓ ${newParticipant.name.trim()} added successfully!`);
          setNewParticipant({ rollNumber: "", name: "", branch: "", section: "" });
          fetchEvent();
          fetchParticipants();
        }
      } else {
        setModalError(data.error || "Failed to add participant. Please try again.");
      }
    } catch {
      setModalError("Network error. Please check your connection and try again.");
    } finally {
      setAddingParticipant(false);
    }
  };

  const closeAddModal = () => {
    setIsAddModalOpen(false);
    setModalError("");
    setModalSuccess("");
    setNewParticipant({ rollNumber: "", name: "", branch: "", section: "" });
  };

  const refreshAllEventData = useCallback(async () => {
    await Promise.all([fetchEvent(), fetchParticipants(), fetchTeams()]);
  }, [fetchEvent, fetchParticipants, fetchTeams]);

  const handleToggleAttendance = async (p: ParticipantData) => {
    const nextStatus = p.attended ? "ABSENT" : "PRESENT";
    setTogglingAttendanceId(p.id);
    setActionBanner(null);
    try {
      const res = await fetch(`/api/admin/events/${params.id}/attendance`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ participantId: p.id, status: nextStatus }),
      });
      const data = await res.json();
      if (!res.ok) {
        setActionBanner({ type: "err", text: data.error || "Failed to update attendance." });
        return;
      }
      setActionBanner({
        type: "ok",
        text: `${p.name} (${p.rollNumber}) marked ${nextStatus}.`,
      });
      await refreshAllEventData();
    } catch {
      setActionBanner({ type: "err", text: "Network error while updating attendance." });
    } finally {
      setTogglingAttendanceId(null);
    }
  };

  const handleRemoveParticipant = async (p: ParticipantData) => {
    if (!confirm(`Remove ${p.name} (${p.rollNumber}) from this event? Their attendance for this event will also be removed.`)) {
      return;
    }
    setRemovingParticipantId(p.id);
    setActionBanner(null);
    try {
      const res = await fetch(
        `/api/admin/events/${params.id}/participants?participantId=${encodeURIComponent(p.id)}`,
        { method: "DELETE" }
      );
      const data = await res.json();
      if (!res.ok) {
        setActionBanner({ type: "err", text: data.error || "Failed to remove participant." });
        return;
      }
      setActionBanner({ type: "ok", text: `Removed ${p.name} from this event.` });
      await refreshAllEventData();
    } catch {
      setActionBanner({ type: "err", text: "Network error while removing participant." });
    } finally {
      setRemovingParticipantId(null);
    }
  };

  const handleTeamPatch = async (payload: Record<string, unknown>, successText?: string) => {
    setTeamBusy(true);
    setTeamModalError("");
    try {
      const res = await fetch(`/api/admin/events/${params.id}/teams`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setTeamModalError(data.error || "Failed to update team.");
        return false;
      }
      if (successText) setActionBanner({ type: "ok", text: successText });
      await refreshAllEventData();
      return true;
    } catch {
      setTeamModalError("Network error while updating team.");
      return false;
    } finally {
      setTeamBusy(false);
    }
  };

  const handleDeleteTeam = async (team: TeamData, mode: "dissolve" | "remove_all") => {
    const promptMsg =
      mode === "dissolve"
        ? `Dissolve team "${team.name}"? All ${team.members.length} members will stay registered as individuals.`
        : `Delete team "${team.name}" AND remove all ${team.members.length} members and their attendance from this event?`;
    if (!confirm(promptMsg)) return;

    setTeamBusy(true);
    setActionBanner(null);
    try {
      const res = await fetch(
        `/api/admin/events/${params.id}/teams?teamId=${encodeURIComponent(team.id)}&mode=${mode}`,
        { method: "DELETE" }
      );
      const data = await res.json();
      if (!res.ok) {
        setActionBanner({ type: "err", text: data.error || "Failed to delete team." });
        return;
      }
      setEditingTeam(null);
      setActionBanner({
        type: "ok",
        text:
          mode === "dissolve"
            ? `Team "${team.name}" dissolved (members kept in event).`
            : `Team "${team.name}" and its members removed from event.`,
      });
      await refreshAllEventData();
    } catch {
      setActionBanner({ type: "err", text: "Network error while updating team." });
    } finally {
      setTeamBusy(false);
    }
  };

  const handleToggleRestrictVolunteers = async () => {
    const nextVal = !restrictVolunteers;
    setVolunteerBusy(true);
    setVolunteerMsg(null);
    try {
      const res = await fetch(`/api/admin/events/${params.id}/volunteers`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ restrictVolunteers: nextVal }),
      });
      if (res.ok) {
        setRestrictVolunteers(nextVal);
        setVolunteerMsg({
          type: "ok",
          text: nextVal
            ? "Scanning restricted to assigned volunteers only."
            : "Open to all active employees & admins.",
        });
      }
    } finally {
      setVolunteerBusy(false);
    }
  };

  const handleAssignVolunteer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedVolunteerId) return;
    setVolunteerBusy(true);
    setVolunteerMsg(null);
    try {
      const res = await fetch(`/api/admin/events/${params.id}/volunteers`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: selectedVolunteerId,
          gateName: gateNameInput.trim() || null,
          enableRestriction: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setVolunteerMsg({ type: "err", text: data.error || "Failed to assign volunteer." });
        return;
      }
      setSelectedVolunteerId("");
      setGateNameInput("");
      setVolunteerMsg({ type: "ok", text: "Volunteer & gate assignment saved." });
      await fetchVolunteers();
    } catch {
      setVolunteerMsg({ type: "err", text: "Network error while assigning volunteer." });
    } finally {
      setVolunteerBusy(false);
    }
  };

  const handleRemoveVolunteer = async (v: VolunteerAssignment) => {
    setVolunteerBusy(true);
    setVolunteerMsg(null);
    try {
      const res = await fetch(
        `/api/admin/events/${params.id}/volunteers?userId=${encodeURIComponent(v.userId)}`,
        { method: "DELETE" }
      );
      if (res.ok) {
        setVolunteerMsg({ type: "ok", text: `Removed ${v.user.name} from this event.` });
        await fetchVolunteers();
      }
    } finally {
      setVolunteerBusy(false);
    }
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchEvent();
    fetchParticipants();
    fetchTeams();
    fetchVolunteers();
  }, [fetchEvent, fetchParticipants, fetchTeams, fetchVolunteers]);

  if (!event) return <div className="p-8 text-center text-slate-500">Loading...</div>;

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header */}
      <div className="glass-panel rounded-2xl p-6 md:p-8 flex flex-col md:flex-row justify-between items-start md:items-center gap-6">
        <div>
          <div className="flex items-center gap-3 mb-2">
            <span className="px-2.5 py-1 bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400 text-xs font-bold rounded-md">
              {event.eventId}
            </span>
            <span className={`px-2.5 py-1 text-xs font-bold rounded-md ${
              event.status === 'ACTIVE' ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400' :
              event.status === 'COMPLETED' ? 'bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-400' :
              'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400'
            }`}>
              {event.status === 'COMPLETED' ? '⏹ Stopped' : event.status}
            </span>
          </div>
          <h1 className="text-3xl font-bold text-slate-900 dark:text-white">{event.name}</h1>
          <div className="flex flex-wrap items-center gap-4 mt-3 text-sm text-slate-500 dark:text-slate-400">
            <span className="flex items-center gap-1.5"><Calendar className="w-4 h-4" /> {event.date} ({event.startTime} - {event.endTime})</span>
            <span className="flex items-center gap-1.5"><MapPin className="w-4 h-4" /> {event.venue || 'TBA'}</span>
          </div>
        </div>

        {/* Stop event button — only shown if ACTIVE */}
        {event.status === 'ACTIVE' && (
          <button
            onClick={handleStopEvent}
            disabled={stoppingEvent}
            className="flex items-center gap-2 px-4 py-2.5 bg-red-600 hover:bg-red-700 text-white rounded-xl text-sm font-semibold transition-colors disabled:opacity-70 shadow-lg shadow-red-500/20 flex-shrink-0"
          >
            {stoppingEvent ? <Loader2 className="w-4 h-4 animate-spin" /> : <StopCircle className="w-4 h-4" />}
            {stoppingEvent ? 'Stopping...' : 'Stop Event'}
          </button>
        )}

        {/* Restart button if stopped */}
        {event.status === 'COMPLETED' && (
          <button
            onClick={async () => {
              if (!confirm('Reactivate this event? Employees will be able to scan again.')) return;
              await fetch(`/api/admin/events/${params.id}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ status: 'ACTIVE' })
              });
              await fetchEvent();
            }}
            className="flex items-center gap-2 px-4 py-2.5 bg-green-600 hover:bg-green-700 text-white rounded-xl text-sm font-semibold transition-colors shadow-lg shadow-green-500/20 flex-shrink-0"
          >
            <CheckCircle2 className="w-4 h-4" /> Reactivate Event
          </button>
        )}

        {/* Generate Certificates */}
        <Link
          href={`/admin/events/${params.id}/certificates`}
          className="flex items-center gap-2 px-4 py-2.5 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-white rounded-xl text-sm font-semibold transition-all shadow-lg shadow-amber-500/20 flex-shrink-0"
        >
          <Award className="w-4 h-4" /> Certificates
        </Link>

        {/* Delete Event */}
        <button
          onClick={() => { setShowDeleteModal(true); setDeleteConfirmText(""); }}
          className="flex items-center gap-2 px-4 py-2.5 bg-red-50 hover:bg-red-100 dark:bg-red-900/20 dark:hover:bg-red-900/40 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-800 rounded-xl text-sm font-semibold transition-colors flex-shrink-0"
        >
          <Trash2 className="w-4 h-4" /> Delete Event
        </button>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-slate-200 dark:border-slate-700 overflow-x-auto">
        {['overview', 'participants', 'teams', 'volunteers', 'registration', 'attendance', 'schedule'].map((tab) => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`px-6 py-3 font-medium text-sm transition-colors border-b-2 whitespace-nowrap ${activeTab === tab ? 'border-blue-600 text-blue-600 dark:border-blue-400 dark:text-blue-400' : 'border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-300'}`}
          >
            {tab === 'schedule' ? (
              <span className="flex items-center gap-1.5"><Clock className="w-3.5 h-3.5" />Schedule</span>
            ) : tab === 'teams' ? (
              <span className="flex items-center gap-1.5">
                <UsersRound className="w-3.5 h-3.5" />
                Teams
                {eventTeams.length > 0 && (
                  <span className="px-1.5 py-0.5 text-[11px] rounded-full bg-purple-100 dark:bg-purple-900/40 text-purple-700 dark:text-purple-300 font-semibold">
                    {eventTeams.length}
                  </span>
                )}
              </span>
            ) : tab === 'volunteers' ? (
              <span className="flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5" />
                Volunteers
                {volunteers.length > 0 && (
                  <span className="px-1.5 py-0.5 text-[11px] rounded-full bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 font-semibold">
                    {volunteers.length}
                  </span>
                )}
              </span>
            ) : tab === 'registration' ? (
              <span className="flex items-center gap-1.5">
                <Link2 className="w-3.5 h-3.5" />
                Self-Registration
                {event.registrationOpen && (
                  <span className="w-2 h-2 rounded-full bg-green-500" title="Registration Open" />
                )}
              </span>
            ) : (
              tab.charAt(0).toUpperCase() + tab.slice(1)
            )}
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="mt-6">
        {activeTab === 'overview' && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="glass-panel p-5 rounded-2xl">
              <p className="text-sm text-slate-500">Registered</p>
              <h3 className="text-2xl font-bold mt-1">{event._count?.participants || 0}</h3>
            </div>
            <div className="glass-panel p-5 rounded-2xl">
              <p className="text-sm text-slate-500">Present</p>
              <h3 className="text-2xl font-bold mt-1 text-green-600">{event._count?.attendance || 0}</h3>
            </div>
            <div className="glass-panel p-5 rounded-2xl lg:col-span-2">
              <h3 className="text-lg font-semibold mb-3">Quick Actions</h3>
              <div className="flex flex-wrap gap-3">
                <Link href={`/admin/events/${event.id}/qr`} className="flex items-center gap-2 px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-lg text-sm font-medium">
                  <QrCode className="w-4 h-4" /> Generate Event QR
                </Link>
                <Link href={`/admin/events/${event.id}/live`} className="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-medium">
                  <Activity className="w-4 h-4" /> Live Dashboard
                </Link>
                <button
                  type="button"
                  onClick={() => setActiveTab('registration')}
                  className="flex items-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-sm font-medium"
                >
                  <Link2 className="w-4 h-4" /> {event.registrationOpen ? 'Registration Open' : 'Self-Registration'}
                </button>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'registration' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-6">
              {/* Toggle & Link Card */}
              <div className="glass-panel rounded-2xl p-6 space-y-5">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h3 className="text-lg font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                      <Link2 className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                      Public Self-Registration Link
                    </h3>
                    <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                      Allow students to register themselves via a shareable link and receive an instant QR pass.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={regOpen}
                    onClick={() => setRegOpen(v => !v)}
                    className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                      regOpen ? 'bg-green-600' : 'bg-slate-300 dark:bg-slate-600'
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-6 w-6 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                        regOpen ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                {/* Shareable URL Box */}
                <div className="p-3.5 bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 rounded-xl flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <code className="flex-1 text-xs sm:text-sm font-mono text-slate-700 dark:text-slate-300 truncate px-1">
                    {getRegisterUrl()}
                  </code>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handleCopyRegLink}
                      className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold transition-colors"
                    >
                      {copiedLink ? <><Check className="w-3.5 h-3.5" /> Copied</> : <><Copy className="w-3.5 h-3.5" /> Copy Link</>}
                    </button>
                    <Link
                      href={getRegisterPath()}
                      target="_blank"
                      className="flex items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-semibold transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5" /> Open
                    </Link>
                  </div>
                </div>
              </div>

              {/* Rules & Limits Form */}
              <div className="glass-panel rounded-2xl p-6 space-y-5">
                <h4 className="font-semibold text-slate-900 dark:text-white">Registration Mode, Team Rules &amp; Limits</h4>

                <div className="space-y-2">
                  <label className="text-sm font-medium text-slate-700 dark:text-slate-300">
                    Registration Mode
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {[
                      { value: "INDIVIDUAL", label: "Individual Only" },
                      { value: "TEAM", label: "Team Only" },
                      { value: "BOTH", label: "Individual & Team" },
                    ].map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setRegMode(opt.value as "INDIVIDUAL" | "TEAM" | "BOTH")}
                        className={`px-3 py-2.5 rounded-xl border text-xs sm:text-sm font-semibold transition-all ${
                          regMode === opt.value
                            ? "bg-blue-600 text-white border-blue-600 shadow-sm"
                            : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-blue-400"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {regMode !== "INDIVIDUAL" && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 p-4 rounded-xl bg-blue-50/60 dark:bg-blue-900/15 border border-blue-100 dark:border-blue-800/40">
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                        Min Team Size
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={20}
                        value={regMinTeam}
                        onChange={e => setRegMinTeam(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                        Max Team Size
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={20}
                        value={regMaxTeam}
                        onChange={e => setRegMaxTeam(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                        Max Teams (Optional)
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={regMaxTeams}
                        onChange={e => setRegMaxTeams(e.target.value)}
                        placeholder="Unlimited"
                        className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                      <p className="text-[11px] text-slate-400">
                        {event._count?.teams || 0} {event._count?.teams === 1 ? "team" : "teams"} registered
                      </p>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                      <Users className="w-4 h-4 text-slate-400" /> Max Capacity
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={regMax}
                      onChange={e => setRegMax(e.target.value)}
                      placeholder="Unlimited"
                      className="w-full px-4 py-2.5 border border-slate-300 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    <p className="text-xs text-slate-400">
                      Currently {event._count?.participants || 0} registered{regMax ? ` / ${regMax} seats` : ''}.
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-sm font-medium text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                      <Clock className="w-4 h-4 text-slate-400" /> Registration Deadline
                    </label>
                    <input
                      type="datetime-local"
                      value={regDeadline}
                      onChange={e => setRegDeadline(e.target.value)}
                      className="w-full px-4 py-2.5 border border-slate-300 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    <p className="text-xs text-slate-400">Leave blank for no deadline.</p>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-sm font-medium text-slate-700 dark:text-slate-300">
                    Allowed Branches (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={regBranchesText}
                    onChange={e => setRegBranchesText(e.target.value)}
                    placeholder="e.g. CSE, ECE, IT, AI&DS (leave blank for all branches)"
                    className="w-full px-4 py-2.5 border border-slate-300 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  {regBranchesText.trim() && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {regBranchesText
                        .split(",")
                        .map(b => b.trim().toUpperCase())
                        .filter(Boolean)
                        .map((b, i) => (
                          <span key={i} className="px-2 py-0.5 bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 rounded text-xs font-medium">
                            {b}
                          </span>
                        ))}
                    </div>
                  )}
                </div>

                {regMsg && (
                  <div className={`p-3 rounded-xl text-sm font-medium ${
                    regMsg.type === 'ok'
                      ? 'bg-green-50 dark:bg-green-900/30 text-green-700 dark:text-green-400'
                      : 'bg-red-50 dark:bg-red-900/30 text-red-700 dark:text-red-400'
                  }`}>
                    {regMsg.text}
                  </div>
                )}

                <div className="flex flex-wrap gap-3 pt-1">
                  <button
                    type="button"
                    onClick={handleSaveRegistration}
                    disabled={regSaving}
                    className="flex items-center gap-2 px-5 py-2.5 bg-gradient-to-r from-blue-600 to-blue-700 hover:from-blue-500 hover:to-blue-600 text-white rounded-xl text-sm font-semibold transition-all shadow-lg shadow-blue-500/20 disabled:opacity-60"
                  >
                    {regSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                    Save Registration Settings
                  </button>
                </div>
              </div>
            </div>

            {/* Poster QR Card */}
            <div className="glass-panel rounded-2xl p-6 flex flex-col items-center text-center justify-between space-y-4">
              <div>
                <h4 className="font-semibold text-slate-900 dark:text-white">Registration Poster QR</h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Print or share this QR code on flyers so students can scan &amp; register.
                </p>
              </div>
              <div className="bg-white p-4 rounded-2xl shadow-sm border border-slate-100">
                <QRCodeSVG
                  id="reg-poster-qr"
                  value={getRegisterUrl()}
                  size={180}
                  level="H"
                  includeMargin={true}
                />
              </div>
              <button
                type="button"
                onClick={handleDownloadRegQr}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white rounded-xl text-sm font-semibold transition-colors"
              >
                <Download className="w-4 h-4" /> Download Poster QR
              </button>
            </div>
          </div>
        )}

        {activeTab === 'schedule' && (
          <div className="max-w-2xl space-y-6">
            {/* Info banner */}
            <div className="glass-panel rounded-2xl p-5 flex gap-4 items-start">
              <div className="w-10 h-10 rounded-xl bg-blue-100 dark:bg-blue-900/40 flex items-center justify-center shrink-0">
                <Clock className="w-5 h-5 text-blue-600 dark:text-blue-400" />
              </div>
              <div>
                <h3 className="font-semibold text-slate-900 dark:text-white">Auto-Scheduling</h3>
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                  Set a date &amp; time to automatically <span className="text-green-600 dark:text-green-400 font-medium">activate</span> this
                  event and/or automatically <span className="text-red-500 dark:text-red-400 font-medium">stop</span> it.
                  The server checks every <strong>60 seconds</strong>.
                </p>
              </div>
            </div>

            {/* Current status chips */}
            <div className="flex flex-wrap gap-3">
              <StatusChip
                label="Activate at"
                value={event.scheduledActivateAt}
                color="green"
                icon={<Zap className="w-3.5 h-3.5" />}
              />
              <StatusChip
                label="Stop at"
                value={event.scheduledDeactivateAt}
                color="red"
                icon={<BellOff className="w-3.5 h-3.5" />}
              />
            </div>

            {/* Form */}
            <div className="glass-panel rounded-2xl p-6 space-y-5">
              <div className="space-y-2">
                <label className="text-sm font-medium text-slate-700 dark:text-slate-300 flex items-center gap-2">
                  <Zap className="w-4 h-4 text-green-500" />
                  Auto-Activate at (local time)
                </label>
                <input
                  type="datetime-local"
                  id="sched-activate"
                  value={schedActivate}
                  onChange={e => setSchedActivate(e.target.value)}
                  className="w-full px-4 py-3 border border-slate-300 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-green-500 text-sm"
                />
                <p className="text-xs text-slate-400">Status will change from DRAFT/UPCOMING → <strong>ACTIVE</strong></p>
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium text-slate-700 dark:text-slate-300 flex items-center gap-2">
                  <BellOff className="w-4 h-4 text-red-500" />
                  Auto-Stop at (local time)
                </label>
                <input
                  type="datetime-local"
                  id="sched-deactivate"
                  value={schedDeactivate}
                  onChange={e => setSchedDeactivate(e.target.value)}
                  className="w-full px-4 py-3 border border-slate-300 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-red-500 text-sm"
                />
                <p className="text-xs text-slate-400">Status will change from ACTIVE → <strong>COMPLETED</strong></p>
              </div>

              {/* Feedback message */}
              {schedMsg && (
                <div className={`p-3 rounded-xl text-sm font-medium ${
                  schedMsg.type === 'ok'
                    ? 'bg-green-50 dark:bg-green-900/30 text-green-700 dark:text-green-400'
                    : 'bg-red-50 dark:bg-red-900/30 text-red-700 dark:text-red-400'
                }`}>
                  {schedMsg.text}
                </div>
              )}

              <div className="flex flex-wrap gap-3 pt-1">
                <button
                  id="save-schedule-btn"
                  onClick={handleSaveSchedule}
                  disabled={schedSaving}
                  className="flex items-center gap-2 px-5 py-2.5 bg-gradient-to-r from-blue-600 to-blue-700 hover:from-blue-500 hover:to-blue-600 text-white rounded-xl text-sm font-semibold transition-all shadow-lg shadow-blue-500/20 disabled:opacity-60"
                >
                  {schedSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                  Save Schedule
                </button>
                <button
                  id="clear-schedule-btn"
                  onClick={handleClearSchedule}
                  disabled={schedSaving}
                  className="flex items-center gap-2 px-5 py-2.5 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-300 rounded-xl text-sm font-semibold transition-colors"
                >
                  <X className="w-4 h-4" /> Clear Schedule
                </button>
                <button
                  id="trigger-scheduler-btn"
                  onClick={handleManualTrigger}
                  disabled={schedTriggering}
                  title="Manually run the scheduler now"
                  className="flex items-center gap-2 px-4 py-2.5 bg-amber-50 dark:bg-amber-900/20 hover:bg-amber-100 dark:hover:bg-amber-900/40 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800 rounded-xl text-sm font-semibold transition-colors"
                >
                  {schedTriggering ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />}
                  Run Now
                </button>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'volunteers' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-6">
              {/* Restriction Toggle */}
              <div className="glass-panel rounded-2xl p-6 flex items-start justify-between gap-4">
                <div>
                  <h3 className="text-lg font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                    <ShieldCheck className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                    Restrict Scanning to Assigned Volunteers
                  </h3>
                  <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                    {restrictVolunteers
                      ? "Only the employees assigned below (and admins) will see this event and be able to scan attendance."
                      : "Currently open to all active employees. Assign a volunteer or enable restriction to limit access."}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={restrictVolunteers}
                  disabled={volunteerBusy}
                  onClick={handleToggleRestrictVolunteers}
                  className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out disabled:opacity-60 ${
                    restrictVolunteers ? "bg-blue-600" : "bg-slate-300 dark:bg-slate-600"
                  }`}
                >
                  <span
                    className={`pointer-events-none inline-block h-6 w-6 transform rounded-full bg-white shadow transition duration-200 ease-in-out ${
                      restrictVolunteers ? "translate-x-5" : "translate-x-0"
                    }`}
                  />
                </button>
              </div>

              {/* Feedback banner */}
              {volunteerMsg && (
                <div className={`p-3.5 rounded-xl text-sm font-medium ${
                  volunteerMsg.type === "ok"
                    ? "bg-green-50 dark:bg-green-900/30 text-green-700 dark:text-green-400 border border-green-200 dark:border-green-800"
                    : "bg-red-50 dark:bg-red-900/30 text-red-700 dark:text-red-400 border border-red-200 dark:border-red-800"
                }`}>
                  {volunteerMsg.text}
                </div>
              )}

              {/* Assigned Volunteers List */}
              <div className="glass-panel rounded-2xl overflow-hidden">
                <div className="p-4 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between">
                  <h4 className="font-semibold text-slate-900 dark:text-white">
                    Assigned Volunteers &amp; Gates ({volunteers.length})
                  </h4>
                  <Link
                    href={`/admin/events/${event.id}/live`}
                    className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    View Live Gate Stats →
                  </Link>
                </div>

                {volunteers.length === 0 ? (
                  <div className="p-10 text-center text-slate-500 text-sm">
                    No volunteers assigned to this event yet.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200/70 dark:divide-slate-700/60">
                    {volunteers.map((v) => (
                      <div key={v.id} className="p-4 flex items-center justify-between gap-4">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-semibold text-slate-900 dark:text-white">
                              {v.user.name}
                            </p>
                            <span className="text-xs px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-medium">
                              {v.user.role}
                            </span>
                            {v.gateName && (
                              <span className="text-xs px-2.5 py-0.5 rounded-full bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 font-semibold">
                                Gate: {v.gateName}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-500 font-mono mt-0.5">
                            @{v.user.username}
                          </p>
                        </div>

                        <button
                          type="button"
                          disabled={volunteerBusy}
                          onClick={() => handleRemoveVolunteer(v)}
                          className="p-2 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-colors disabled:opacity-50"
                          title="Remove volunteer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Assign Volunteer Form */}
            <form onSubmit={handleAssignVolunteer} className="glass-panel rounded-2xl p-6 space-y-4 h-fit">
              <h4 className="font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-blue-500" /> Assign Volunteer / Gate
              </h4>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                  Staff Member <span className="text-red-500">*</span>
                </label>
                <select
                  required
                  value={selectedVolunteerId}
                  onChange={e => setSelectedVolunteerId(e.target.value)}
                  className="w-full px-3 py-2.5 border border-slate-300 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="">Select employee or admin...</option>
                  {availableUsers.map(u => (
                    <option key={u.id} value={u.id}>
                      {u.name} (@{u.username} • {u.role})
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                  Gate / Desk Label (Optional)
                </label>
                <input
                  type="text"
                  value={gateNameInput}
                  onChange={e => setGateNameInput(e.target.value)}
                  placeholder="e.g. Main Gate, Audi Door 1, Desk B"
                  className="w-full px-3 py-2.5 border border-slate-300 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <p className="text-[11px] text-slate-400">
                  Shown on the volunteer&apos;s scanner and on the Live Dashboard stats.
                </p>
              </div>

              <button
                type="submit"
                disabled={volunteerBusy || !selectedVolunteerId}
                className="w-full py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-sm font-semibold transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
              >
                {volunteerBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />}
                Assign Volunteer
              </button>
            </form>
          </div>
        )}

        {activeTab === 'teams' && (
          <div className="space-y-4">
            {actionBanner && (
              <div className={`p-3.5 rounded-xl text-sm font-medium flex items-center justify-between ${
                actionBanner.type === 'ok'
                  ? 'bg-green-50 dark:bg-green-900/30 text-green-700 dark:text-green-400 border border-green-200 dark:border-green-800'
                  : 'bg-red-50 dark:bg-red-900/30 text-red-700 dark:text-red-400 border border-red-200 dark:border-red-800'
              }`}>
                <span>{actionBanner.text}</span>
                <button type="button" onClick={() => setActionBanner(null)} className="opacity-70 hover:opacity-100">
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {eventTeams.length === 0 ? (
              <div className="glass-panel rounded-2xl p-12 text-center space-y-2">
                <UsersRound className="w-12 h-12 mx-auto text-slate-300 dark:text-slate-600" />
                <h3 className="text-lg font-semibold text-slate-900 dark:text-white">No Teams Registered</h3>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Enable Team or Both mode in Self-Registration to collect team registrations.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {eventTeams.map((team) => {
                  const presentCount = team.members.filter(m => m.attended).length;
                  return (
                    <div key={team.id} className="glass-panel rounded-2xl p-5 flex flex-col justify-between space-y-4">
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <h3 className="text-lg font-bold text-slate-900 dark:text-white">{team.name}</h3>
                            <p className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                              Code: <span className="font-bold text-blue-600 dark:text-blue-400">{team.joinCode}</span> • {team.members.length} {team.members.length === 1 ? 'member' : 'members'} • {presentCount} present
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingTeam(team);
                              setEditTeamName(team.name);
                              setAddMemberId("");
                              setTeamModalError("");
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-50 dark:bg-blue-900/20 hover:bg-blue-100 dark:hover:bg-blue-900/40 text-blue-700 dark:text-blue-300 rounded-lg text-xs font-semibold transition-colors"
                          >
                            <Pencil className="w-3.5 h-3.5" /> Edit
                          </button>
                        </div>

                        <div className="divide-y divide-slate-200/70 dark:divide-slate-700/60 rounded-xl border border-slate-200/80 dark:border-slate-700/60 overflow-hidden bg-white/50 dark:bg-slate-900/40">
                          {team.members.map((m) => (
                            <div key={m.id} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                              <div className="min-w-0">
                                <p className="font-semibold text-slate-800 dark:text-slate-200 truncate flex items-center gap-1.5">
                                  {m.teamRole === 'LEADER' && <Crown className="w-3.5 h-3.5 text-amber-500 shrink-0" />}
                                  {m.name}
                                </p>
                                <p className="font-mono text-slate-500">
                                  {m.rollNumber}{m.branch ? ` • ${m.branch}` : ''}
                                </p>
                              </div>
                              <span className={`px-2 py-0.5 rounded font-semibold shrink-0 ${
                                m.attended
                                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400'
                                  : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                              }`}>
                                {m.attended ? 'Present' : 'Absent'}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-700/60">
                        <button
                          type="button"
                          disabled={teamBusy}
                          onClick={() => handleDeleteTeam(team, "dissolve")}
                          className="flex-1 px-3 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-semibold transition-colors disabled:opacity-50"
                        >
                          Dissolve Team
                        </button>
                        <button
                          type="button"
                          disabled={teamBusy}
                          onClick={() => handleDeleteTeam(team, "remove_all")}
                          className="px-3 py-2 bg-red-50 dark:bg-red-900/20 hover:bg-red-100 dark:hover:bg-red-900/40 text-red-600 dark:text-red-400 rounded-xl text-xs font-semibold transition-colors disabled:opacity-50"
                        >
                          Remove All
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {activeTab === 'participants' && (
          <div className="space-y-6">
            <ExcelUploader eventId={event.id} onUploadSuccess={() => { fetchEvent(); fetchParticipants(); }} />

            {actionBanner && (
              <div className={`p-3.5 rounded-xl text-sm font-medium flex items-center justify-between ${
                actionBanner.type === 'ok'
                  ? 'bg-green-50 dark:bg-green-900/30 text-green-700 dark:text-green-400 border border-green-200 dark:border-green-800'
                  : 'bg-red-50 dark:bg-red-900/30 text-red-700 dark:text-red-400 border border-red-200 dark:border-red-800'
              }`}>
                <span>{actionBanner.text}</span>
                <button type="button" onClick={() => setActionBanner(null)} className="opacity-70 hover:opacity-100">
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}
            
            <div className="glass-panel rounded-2xl overflow-hidden">
              {/* Header row */}
              <div className="p-4 border-b border-slate-200 dark:border-slate-700 bg-white/50 dark:bg-slate-800/50 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                <h3 className="font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                  Authorized Participants
                  <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                    {filteredParticipants.length === participants.length
                      ? `${participants.length} total`
                      : `${filteredParticipants.length} of ${participants.length}`}
                  </span>
                </h3>
                <button
                  onClick={() => setIsAddModalOpen(true)}
                  className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-medium transition-colors flex items-center gap-2"
                >
                  <UserPlus className="w-4 h-4" /> Add Member Manually
                </button>
              </div>

              {/* Search & Filter bar */}
              <div className="px-4 py-3 bg-slate-50/70 dark:bg-slate-800/30 border-b border-slate-200 dark:border-slate-700 flex flex-wrap gap-2 items-center">
                <div className="relative flex-1 min-w-48">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                  <input
                    type="text"
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                    placeholder="Search by name or roll number…"
                    className="w-full pl-9 pr-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 transition-all"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <SlidersHorizontal className="w-4 h-4 text-slate-400" />
                  {branches.length > 0 && (
                    <select
                      value={filterBranch}
                      onChange={e => { setFilterBranch(e.target.value); setFilterSection(""); }}
                      className="px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 transition-all"
                    >
                      <option value="">All Branches</option>
                      {branches.map(b => <option key={b} value={b}>{b}</option>)}
                    </select>
                  )}
                  {sections.length > 0 && (
                    <select
                      value={filterSection}
                      onChange={e => setFilterSection(e.target.value)}
                      className="px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 transition-all"
                    >
                      <option value="">All Sections</option>
                      {sections.map(s => <option key={s} value={s}>{s}</option>)}
                    </select>
                  )}
                  {teams.length > 0 && (
                    <select
                      value={filterTeam}
                      onChange={e => setFilterTeam(e.target.value)}
                      className="px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 transition-all"
                    >
                      <option value="">All Teams</option>
                      {teams.map(t => <option key={t} value={t}>{t}</option>)}
                    </select>
                  )}
                  <select
                    value={filterAttendance}
                    onChange={e => setFilterAttendance(e.target.value as "" | "PRESENT" | "ABSENT")}
                    className="px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 transition-all"
                  >
                    <option value="">All Attendance</option>
                    <option value="PRESENT">Present Only</option>
                    <option value="ABSENT">Absent Only</option>
                  </select>
                  {(search || filterBranch || filterSection || filterTeam || filterAttendance) && (
                    <button
                      onClick={() => { setSearch(""); setFilterBranch(""); setFilterSection(""); setFilterTeam(""); setFilterAttendance(""); }}
                      className="px-3 py-2 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-colors border border-red-200 dark:border-red-800"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              {/* Table */}
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/50">
                      <th className="p-3 border-b dark:border-slate-700 text-xs font-semibold text-slate-500 uppercase">#</th>
                      <th className="p-3 border-b dark:border-slate-700 text-xs font-semibold text-slate-500 uppercase">Roll Number</th>
                      <th className="p-3 border-b dark:border-slate-700 text-xs font-semibold text-slate-500 uppercase">Name</th>
                      <th className="p-3 border-b dark:border-slate-700 text-xs font-semibold text-slate-500 uppercase">Branch</th>
                      <th className="p-3 border-b dark:border-slate-700 text-xs font-semibold text-slate-500 uppercase">Section</th>
                      <th className="p-3 border-b dark:border-slate-700 text-xs font-semibold text-slate-500 uppercase">Team</th>
                      <th className="p-3 border-b dark:border-slate-700 text-xs font-semibold text-slate-500 uppercase">Attendance</th>
                      <th className="p-3 border-b dark:border-slate-700 text-xs font-semibold text-slate-500 uppercase text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                    {filteredParticipants.map((p, i) => (
                      <tr key={p.id} className="hover:bg-blue-50/40 dark:hover:bg-blue-900/10 transition-colors cursor-pointer group">
                        <td className="p-3 text-slate-400 text-xs w-10">{i + 1}</td>
                        <td className="p-3 font-mono font-medium text-slate-900 dark:text-white">{p.rollNumber}</td>
                        <td className="p-3">
                          <Link
                            href={`/admin/participants/${p.id}`}
                            className="text-slate-700 dark:text-slate-300 group-hover:text-blue-600 dark:group-hover:text-blue-400 font-medium transition-colors"
                          >
                            {p.name}
                          </Link>
                        </td>
                        <td className="p-3">
                          {p.branch ? (
                            <span className="px-2 py-0.5 bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-400 rounded text-xs font-medium">{p.branch}</span>
                          ) : <span className="text-slate-400">—</span>}
                        </td>
                        <td className="p-3">
                          {p.section ? (
                            <span className="px-2 py-0.5 bg-purple-50 dark:bg-purple-900/20 text-purple-700 dark:text-purple-400 rounded text-xs font-medium">{p.section}</span>
                          ) : <span className="text-slate-400">—</span>}
                        </td>
                        <td className="p-3">
                          {p.teamName ? (
                            <span className="px-2 py-0.5 bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-400 rounded text-xs font-medium">
                              {p.teamName}{p.teamRole === "LEADER" ? " ★" : ""}
                            </span>
                          ) : <span className="text-slate-400">—</span>}
                        </td>
                        <td className="p-3">
                          <button
                            type="button"
                            disabled={togglingAttendanceId === p.id}
                            onClick={() => handleToggleAttendance(p)}
                            title={p.attended ? "Click to mark Absent" : "Click to mark Present"}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold transition-colors disabled:opacity-50 ${
                              p.attended
                                ? "bg-emerald-100 hover:bg-emerald-200 text-emerald-700 dark:bg-emerald-900/30 dark:hover:bg-emerald-900/50 dark:text-emerald-400"
                                : "bg-slate-100 hover:bg-blue-100 text-slate-600 hover:text-blue-700 dark:bg-slate-800 dark:hover:bg-blue-900/30 dark:text-slate-400 dark:hover:text-blue-300"
                            }`}
                          >
                            {togglingAttendanceId === p.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <CheckCircle2 className="w-3 h-3" />
                            )}
                            {p.attended ? "Present" : "Mark Present"}
                          </button>
                        </td>
                        <td className="p-3 text-right">
                          <div className="inline-flex items-center gap-2">
                            <Link
                              href={`/admin/participants/${p.id}`}
                              className="text-xs text-blue-500 dark:text-blue-400 hover:underline font-medium"
                            >
                              Profile
                            </Link>
                            <button
                              type="button"
                              disabled={removingParticipantId === p.id}
                              onClick={() => handleRemoveParticipant(p)}
                              title="Remove from event"
                              className="p-1.5 text-red-500 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-colors disabled:opacity-50"
                            >
                              {removingParticipantId === p.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Trash2 className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                    {filteredParticipants.length === 0 && (
                      <tr>
                        <td colSpan={8} className="p-10 text-center text-slate-500">
                          {participants.length === 0 ? 'No participants registered yet.' : 'No participants match your search.'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'attendance' && (
          <div className="glass-panel p-8 text-center rounded-2xl">
            <Activity className="w-12 h-12 mx-auto text-slate-400 mb-4" />
            <h3 className="text-lg font-medium text-slate-900 dark:text-white mb-2">Live Attendance Tracking</h3>
            <p className="text-slate-500 mb-6">Open the live dashboard to view real-time scans.</p>
            <Link href={`/admin/events/${event.id}/live`} className="inline-flex items-center gap-2 px-6 py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-medium transition-colors">
              Open Live Dashboard
            </Link>
          </div>
        )}
      </div>

      {/* Edit Team Modal */}
      {editingTeam && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in">
          <div className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-lg overflow-hidden shadow-2xl border border-slate-200 dark:border-slate-700">
            <div className="flex items-center justify-between p-4 border-b border-slate-200 dark:border-slate-700">
              <h3 className="font-bold text-lg text-slate-900 dark:text-white flex items-center gap-2">
                <UsersRound className="w-5 h-5 text-blue-500" />
                Edit Team
              </h3>
              <button
                type="button"
                onClick={() => setEditingTeam(null)}
                className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg"
              >
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>

            <div className="p-5 space-y-5 max-h-[80vh] overflow-y-auto">
              {teamModalError && (
                <div className="p-3 bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 rounded-xl text-red-700 dark:text-red-300 text-sm">
                  {teamModalError}
                </div>
              )}

              {/* Rename Team */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold uppercase text-slate-500">Team Name</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    maxLength={60}
                    value={editTeamName}
                    onChange={e => setEditTeamName(e.target.value)}
                    className="flex-1 px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <button
                    type="button"
                    disabled={teamBusy || !editTeamName.trim() || editTeamName.trim() === editingTeam.name}
                    onClick={() =>
                      handleTeamPatch(
                        { teamId: editingTeam.id, name: editTeamName.trim() },
                        `Team renamed to "${editTeamName.trim()}".`
                      )
                    }
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold disabled:opacity-50"
                  >
                    Rename
                  </button>
                </div>
              </div>

              {/* Members */}
              <div className="space-y-2">
                <label className="text-xs font-semibold uppercase text-slate-500">
                  Team Members ({editingTeam.members.length})
                </label>
                <div className="divide-y divide-slate-200 dark:divide-slate-700 border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden">
                  {editingTeam.members.map(m => (
                    <div key={m.id} className="p-3 flex items-center justify-between gap-3 text-sm bg-slate-50/60 dark:bg-slate-800/40">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 dark:text-white truncate flex items-center gap-1.5">
                          {m.teamRole === 'LEADER' && <Crown className="w-4 h-4 text-amber-500 shrink-0" />}
                          {m.name}
                        </p>
                        <p className="text-xs font-mono text-slate-500">{m.rollNumber}</p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {m.teamRole !== 'LEADER' && (
                          <button
                            type="button"
                            disabled={teamBusy}
                            onClick={() =>
                              handleTeamPatch(
                                { teamId: editingTeam.id, leaderParticipantId: m.id },
                                `${m.name} promoted to Team Leader.`
                              )
                            }
                            title="Make Team Leader"
                            className="px-2.5 py-1 bg-amber-50 dark:bg-amber-900/20 hover:bg-amber-100 text-amber-700 dark:text-amber-300 rounded-lg text-xs font-semibold"
                          >
                            Make Leader
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={teamBusy}
                          onClick={() =>
                            handleTeamPatch(
                              { teamId: editingTeam.id, removeParticipantId: m.id },
                              `Removed ${m.name} from team.`
                            )
                          }
                          title="Remove from team (keeps in event)"
                          className="p-1.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg"
                        >
                          <UserMinus className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Add Existing Unassigned Participant */}
              {unassignedParticipants.length > 0 && (
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold uppercase text-slate-500">
                    Add Unassigned Participant to Team
                  </label>
                  <div className="flex gap-2">
                    <select
                      value={addMemberId}
                      onChange={e => setAddMemberId(e.target.value)}
                      className="flex-1 px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      <option value="">Select student...</option>
                      {unassignedParticipants.map(p => (
                        <option key={p.id} value={p.id}>
                          {p.rollNumber} — {p.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={teamBusy || !addMemberId}
                      onClick={async () => {
                        const ok = await handleTeamPatch(
                          { teamId: editingTeam.id, addParticipantId: addMemberId },
                          "Added member to team."
                        );
                        if (ok) setAddMemberId("");
                      }}
                      className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold disabled:opacity-50"
                    >
                      Add
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Add Participant Modal */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fade-in">
          <div className="bg-white dark:bg-slate-800 rounded-2xl w-full max-w-md overflow-hidden shadow-2xl border border-slate-200 dark:border-slate-700">
            <div className="flex justify-between items-center p-4 border-b border-slate-100 dark:border-slate-700">
              <h3 className="font-bold text-lg text-slate-900 dark:text-white flex items-center gap-2">
                <UserPlus className="w-5 h-5 text-blue-500" />
                Add Participant
              </h3>
              <button onClick={closeAddModal} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg transition-colors">
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>

            {/* Inline success banner */}
            {modalSuccess && (
              <div className="mx-5 mt-4 p-3 bg-green-50 dark:bg-green-900/30 border border-green-200 dark:border-green-700 rounded-xl flex items-center gap-2 text-green-700 dark:text-green-300 text-sm font-medium">
                {modalSuccess}
                <button onClick={() => setModalSuccess("")} className="ml-auto text-green-500 hover:text-green-700"><X className="w-4 h-4" /></button>
              </div>
            )}

            {/* Inline error banner */}
            {modalError && (
              <div className="mx-5 mt-4 p-3 bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-700 rounded-xl flex items-center gap-2 text-red-700 dark:text-red-300 text-sm">
                {modalError}
                <button onClick={() => setModalError("")} className="ml-auto text-red-400 hover:text-red-600"><X className="w-4 h-4" /></button>
              </div>
            )}
            
            <form onSubmit={handleAddParticipant} className="p-5 space-y-4">
              <div className="space-y-1">
                <label className="text-sm font-medium text-slate-700 dark:text-slate-300">Roll Number <span className="text-red-500">*</span></label>
                <input 
                  type="text" required
                  value={newParticipant.rollNumber}
                  onChange={e => { setNewParticipant({...newParticipant, rollNumber: e.target.value}); setModalError(""); setModalSuccess(""); }}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500"
                  placeholder="e.g. 21A91A0501"
                />
              </div>
              
              <div className="space-y-1">
                <label className="text-sm font-medium text-slate-700 dark:text-slate-300">Full Name <span className="text-red-500">*</span></label>
                <input 
                  type="text" required
                  value={newParticipant.name}
                  onChange={e => setNewParticipant({...newParticipant, name: e.target.value})}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500"
                  placeholder="e.g. John Doe"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-sm font-medium text-slate-700 dark:text-slate-300">Branch</label>
                  <input 
                    type="text"
                    value={newParticipant.branch}
                    onChange={e => setNewParticipant({...newParticipant, branch: e.target.value})}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500"
                    placeholder="e.g. CSE"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-sm font-medium text-slate-700 dark:text-slate-300">Section</label>
                  <input 
                    type="text"
                    value={newParticipant.section}
                    onChange={e => setNewParticipant({...newParticipant, section: e.target.value})}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500"
                    placeholder="e.g. A"
                  />
                </div>
              </div>

              <div className="pt-2 flex justify-end gap-3">
                <button type="button" onClick={closeAddModal} className="px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-xl transition-colors">
                  Done
                </button>
                <button type="submit" disabled={addingParticipant || !newParticipant.rollNumber || !newParticipant.name} className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-sm font-medium transition-colors disabled:opacity-70 flex items-center gap-2">
                  {addingParticipant ? <Loader2 className="w-4 h-4 animate-spin" /> : "Add Participant"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Delete Confirmation Modal ─────────────────── */}
      {showDeleteModal && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 z-50 animate-fade-in">
          <div className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-md shadow-2xl overflow-hidden">
            <div className="p-6 flex items-start gap-4">
              <div className="w-12 h-12 rounded-full bg-red-100 dark:bg-red-900/30 flex items-center justify-center flex-shrink-0">
                <AlertTriangle className="w-6 h-6 text-red-600 dark:text-red-400" />
              </div>
              <div>
                <h2 className="text-xl font-bold text-slate-900 dark:text-white">Delete Event?</h2>
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                  This will permanently delete <strong>&ldquo;{event?.name}&rdquo;</strong> along with all attendance records and participant assignments. This action cannot be undone.
                </p>
              </div>
            </div>

            <div className="px-6 pb-6 space-y-4">
              <div className="space-y-1.5">
                <label className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  Type <span className="font-mono font-bold text-red-600 dark:text-red-400">{event?.name}</span> to confirm
                </label>
                <input
                  type="text"
                  value={deleteConfirmText}
                  onChange={e => setDeleteConfirmText(e.target.value)}
                  className="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-red-500 transition-all"
                  placeholder="Type event name to confirm..."
                  autoFocus
                />
              </div>
              <div className="flex gap-3">
                <button
                  onClick={() => setShowDeleteModal(false)}
                  disabled={deletingEvent}
                  className="flex-1 px-4 py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-xl text-sm font-semibold transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={handleDeleteEvent}
                  disabled={deletingEvent || deleteConfirmText !== event?.name}
                  className="flex-1 px-4 py-2.5 bg-red-600 hover:bg-red-700 text-white rounded-xl text-sm font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex justify-center items-center gap-2"
                >
                  {deletingEvent ? <><Loader2 className="w-4 h-4 animate-spin" /> Deleting...</> : <><Trash2 className="w-4 h-4" /> Delete Permanently</>}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function StatusChip({
  label,
  value,
  color,
  icon,
}: {
  label: string;
  value?: string | null;
  color: 'green' | 'red';
  icon: React.ReactNode;
}) {
  // Capture "now" once at mount — calling Date.now() directly in render
  // violates React's purity rules (impure function during render).
  const [now] = useState(() => Date.now());

  const colorMap = {
    green: 'bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-400 border-green-200 dark:border-green-800',
    red:   'bg-red-50   dark:bg-red-900/20   text-red-700   dark:text-red-400   border-red-200   dark:border-red-800',
  };
  const neutral = 'bg-slate-50 dark:bg-slate-800 text-slate-400 dark:text-slate-500 border-slate-200 dark:border-slate-700';

  if (!value) {
    return (
      <span className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-medium ${neutral}`}>
        {icon} {label}: <em>Not set</em>
      </span>
    );
  }

  const d = new Date(value);
  const diff = d.getTime() - now;
  const absMin = Math.round(Math.abs(diff) / 60000);
  const relative = diff > 0
    ? absMin < 60 ? `in ${absMin}m` : `in ${Math.round(absMin / 60)}h`
    : `${absMin}m ago`;

  return (
    <span className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-medium ${colorMap[color]}`}>
      {icon}
      <span>{label}: <strong>{d.toLocaleString()}</strong></span>
      <span className="opacity-70">({relative})</span>
    </span>
  );
}

