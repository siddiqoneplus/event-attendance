"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ScrollText,
  Search,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  User,
  CalendarDays,
  Globe,
  Clock,
  Loader2,
} from "lucide-react";
import { formatDistanceToNow } from "date-fns";

interface AuditLogEntry {
  id: string;
  userId: string | null;
  action: string;
  eventId: string | null;
  details: string | null;
  timestamp: string;
  ipAddress: string | null;
  actor: {
    id: string;
    name: string;
    username: string;
    role: string;
  } | null;
  event: {
    id: string;
    eventId: string;
    name: string;
  } | null;
}

function getActionBadgeClass(action: string): string {
  if (action.includes("DELETE") || action.includes("REMOVED")) {
    return "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400";
  }
  if (action.includes("CREATED") || action.includes("ADDED") || action.includes("ASSIGNED")) {
    return "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400";
  }
  if (action.includes("OVERRIDE") || action.includes("STATUS") || action.includes("MERGED")) {
    return "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300";
  }
  if (action.includes("AUTO_")) {
    return "bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300";
  }
  return "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300";
}

export default function AuditLogsPage() {
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [actions, setActions] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState("");
  const [actionFilter, setActionFilter] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);

  const fetchLogs = useCallback(
    async (targetPage: number, targetAction: string, targetSearch: string) => {
      setLoading(true);
      try {
        const params = new URLSearchParams({
          page: String(targetPage),
          limit: "50",
        });
        if (targetAction) params.set("action", targetAction);
        if (targetSearch.trim()) params.set("search", targetSearch.trim());

        const res = await fetch(`/api/admin/audit-logs?${params.toString()}`);
        const data = await res.json();
        if (res.ok) {
          setLogs(data.logs || []);
          setActions(data.actions || []);
          setTotalPages(data.totalPages || 1);
          setTotal(data.total || 0);
        }
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchLogs(page, actionFilter, search);
    }, search ? 250 : 0);
    return () => clearTimeout(timer);
  }, [page, actionFilter, search, fetchLogs]);

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2.5">
            <ScrollText className="w-6 h-6 text-blue-600 dark:text-blue-400" />
            Audit Logs
          </h1>
          <p className="text-slate-500 dark:text-slate-400 mt-1">
            Full activity trail across events, attendance overrides, teams, volunteers, and users.
          </p>
        </div>

        <button
          type="button"
          onClick={() => fetchLogs(page, actionFilter, search)}
          disabled={loading}
          className="inline-flex items-center gap-2 px-4 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-xl text-sm font-semibold text-slate-700 dark:text-slate-200 transition-colors w-fit"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {/* Filters */}
      <div className="glass-panel rounded-2xl p-4 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search details, action, or IP address..."
            className="w-full pl-10 pr-4 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>

        <select
          value={actionFilter}
          onChange={(e) => {
            setActionFilter(e.target.value);
            setPage(1);
          }}
          className="px-3.5 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
        >
          <option value="">All Actions ({total})</option>
          {actions.map((act) => (
            <option key={act} value={act}>
              {act}
            </option>
          ))}
        </select>
      </div>

      {/* Logs Table */}
      <div className="glass-panel rounded-2xl overflow-hidden">
        {loading && logs.length === 0 ? (
          <div className="p-12 flex items-center justify-center gap-2 text-slate-500">
            <Loader2 className="w-5 h-5 animate-spin" /> Loading audit logs...
          </div>
        ) : logs.length === 0 ? (
          <div className="p-12 text-center text-slate-500">
            <ScrollText className="w-12 h-12 mx-auto mb-3 opacity-20" />
            <p className="font-medium">No audit log entries found yet.</p>
            <p className="text-xs text-slate-400 mt-1">
              Actions like manual attendance overrides, user changes, team edits, and event updates will appear here.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200/70 dark:divide-slate-700/60">
            {logs.map((log) => (
              <div
                key={log.id}
                className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-2.5 py-0.5 rounded-md text-xs font-mono font-bold ${getActionBadgeClass(
                        log.action
                      )}`}
                    >
                      {log.action}
                    </span>

                    {log.event ? (
                      <Link
                        href={`/admin/events/${log.event.id}`}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                      >
                        <CalendarDays className="w-3.5 h-3.5" />
                        {log.event.name} ({log.event.eventId})
                      </Link>
                    ) : log.eventId ? (
                      <span className="text-xs font-mono text-slate-400">
                        Event ID: {log.eventId}
                      </span>
                    ) : null}
                  </div>

                  {log.details && (
                    <p className="text-sm text-slate-800 dark:text-slate-200 break-words">
                      {log.details}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1">
                      <User className="w-3.5 h-3.5" />
                      {log.actor
                        ? `${log.actor.name} (@${log.actor.username})`
                        : log.userId
                        ? `User ${log.userId}`
                        : "System / Scheduler"}
                    </span>
                    {log.ipAddress && (
                      <span className="inline-flex items-center gap-1 font-mono">
                        <Globe className="w-3.5 h-3.5" />
                        {log.ipAddress}
                      </span>
                    )}
                  </div>
                </div>

                <div className="text-left lg:text-right shrink-0">
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-300 inline-flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-slate-400" />
                    {formatDistanceToNow(new Date(log.timestamp), { addSuffix: true })}
                  </p>
                  <p className="text-[11px] text-slate-400 mt-0.5 font-mono">
                    {new Date(log.timestamp).toLocaleString()}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="p-4 border-t border-slate-200 dark:border-slate-700 flex items-center justify-between text-xs text-slate-500">
            <span>
              Page {page} of {totalPages} ({total} total entries)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold disabled:opacity-40"
              >
                <ChevronLeft className="w-3.5 h-3.5" /> Prev
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold disabled:opacity-40"
              >
                Next <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
