"use client";

import { useEffect, useState } from "react";
import {
  Users,
  CalendarCheck,
  CalendarDays,
  Activity,
  Percent,
  MapPin,
  Clock,
  Award,
  ArrowRight,
  Plus,
  BarChart3,
} from "lucide-react";
import Link from "next/link";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Cell,
} from "recharts";

interface RecentEventItem {
  id: string;
  eventId: string;
  name: string;
  date: string;
  startTime: string;
  endTime: string;
  venue: string | null;
  status: string;
  registrationOpen: boolean;
  registered: number;
  attended: number;
  teams: number;
  rate: number;
}

interface EventChartPoint {
  label: string;
  fullName: string;
  eventId: string;
  registered: number;
  attended: number;
  rate: number;
}

interface BranchPoint {
  branch: string;
  count: number;
}

interface DashboardStats {
  totalEvents: number;
  activeEvents: number;
  totalParticipants: number;
  todaysAttendance: number;
  attendancePercentage: number;
  recentEvents: RecentEventItem[];
  eventChartData: EventChartPoint[];
  branchBreakdown: BranchPoint[];
}

const STATUS_BADGE: Record<string, string> = {
  ACTIVE: "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400",
  UPCOMING: "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400",
  DRAFT: "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400",
  COMPLETED: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400",
  CANCELLED: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400",
};

const BRANCH_COLORS = [
  "#3b82f6",
  "#8b5cf6",
  "#10b981",
  "#f59e0b",
  "#ec4899",
  "#06b6d4",
  "#6366f1",
];

export default function AdminDashboard() {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    fetch("/api/admin/stats")
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        if (!data.error) setStats(data);
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const statCards = [
    {
      title: "Total Events",
      value: stats?.totalEvents ?? "-",
      icon: CalendarDays,
      color: "from-blue-500 to-blue-600",
    },
    {
      title: "Active Events",
      value: stats?.activeEvents ?? "-",
      icon: Activity,
      color: "from-green-500 to-green-600",
    },
    {
      title: "Total Participants",
      value: stats?.totalParticipants ?? "-",
      icon: Users,
      color: "from-purple-500 to-purple-600",
    },
    {
      title: "Today's Attendance",
      value: stats?.todaysAttendance ?? "-",
      icon: CalendarCheck,
      color: "from-orange-500 to-orange-600",
    },
    {
      title: "Attendance Rate",
      value: stats ? `${stats.attendancePercentage}%` : "-",
      icon: Percent,
      color: "from-pink-500 to-pink-600",
    },
  ];

  const recentEvents = stats?.recentEvents ?? [];
  const eventChartData = stats?.eventChartData ?? [];
  const branchBreakdown = stats?.branchBreakdown ?? [];

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            Dashboard Overview
          </h1>
          <p className="text-slate-500 dark:text-slate-400 mt-1">
            Welcome back. Here&apos;s what&apos;s happening across your events.
          </p>
        </div>
        <Link
          href="/admin/events/create"
          className="inline-flex items-center gap-2 px-4 py-2.5 bg-gradient-to-r from-blue-600 to-blue-700 hover:from-blue-500 hover:to-blue-600 text-white rounded-xl text-sm font-semibold shadow-lg shadow-blue-500/20 transition-all w-fit"
        >
          <Plus className="w-4 h-4" /> Create Event
        </Link>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
        {statCards.map((card, idx) => {
          const Icon = card.icon;
          return (
            <div key={idx} className="glass-panel p-5 rounded-2xl flex flex-col gap-4">
              <div
                className={`w-10 h-10 rounded-xl bg-gradient-to-tr ${card.color} flex items-center justify-center shadow-lg`}
              >
                <Icon className="w-5 h-5 text-white" />
              </div>
              <div>
                <p className="text-sm font-medium text-slate-500 dark:text-slate-400">
                  {card.title}
                </p>
                <h3 className="text-2xl font-bold text-slate-900 dark:text-white mt-1">
                  {card.value}
                </h3>
              </div>
            </div>
          );
        })}
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Event Turnout Chart */}
        <div className="glass-panel rounded-2xl p-6 lg:col-span-2 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <BarChart3 className="w-5 h-5 text-blue-500" />
                Event Turnout (Registered vs Present)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Last {eventChartData.length} events in chronological order
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs">
              <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                <span className="w-2.5 h-2.5 rounded-sm bg-blue-500" /> Registered
              </span>
              <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" /> Present
              </span>
            </div>
          </div>

          {loading ? (
            <div className="h-[270px] flex items-center justify-center text-sm text-slate-400">
              Loading chart...
            </div>
          ) : eventChartData.length === 0 ? (
            <div className="h-[270px] flex flex-col items-center justify-center text-sm text-slate-400">
              <BarChart3 className="w-10 h-10 mb-2 opacity-25" />
              Create an event to see turnout analytics.
            </div>
          ) : (
            <div className="w-full h-[270px] min-w-0">
              <ResponsiveContainer width="100%" height={270}>
                <BarChart
                  data={eventChartData}
                  margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" opacity={0.2} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: "#64748b" }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: "#64748b" }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "rgba(15, 23, 42, 0.92)",
                      border: "none",
                      borderRadius: "12px",
                      color: "#f8fafc",
                      fontSize: "12px",
                    }}
                    labelFormatter={(_label, payload) => {
                      const item = payload?.[0]?.payload as EventChartPoint | undefined;
                      return item ? `${item.fullName} (${item.rate}% turnout)` : "";
                    }}
                  />
                  <Bar
                    dataKey="registered"
                    name="Registered"
                    fill="#3b82f6"
                    radius={[6, 6, 0, 0]}
                    maxBarSize={32}
                  />
                  <Bar
                    dataKey="attended"
                    name="Present"
                    fill="#10b981"
                    radius={[6, 6, 0, 0]}
                    maxBarSize={32}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Participants by Branch Chart */}
        <div className="glass-panel rounded-2xl p-6 min-w-0">
          <div className="mb-5">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Users className="w-5 h-5 text-purple-500" />
              Participants by Branch
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Top departments across your participant database
            </p>
          </div>

          {loading ? (
            <div className="h-[270px] flex items-center justify-center text-sm text-slate-400">
              Loading breakdown...
            </div>
          ) : branchBreakdown.length === 0 ? (
            <div className="h-[270px] flex flex-col items-center justify-center text-sm text-slate-400">
              <Users className="w-10 h-10 mb-2 opacity-25" />
              No participant records yet.
            </div>
          ) : (
            <div className="w-full h-[270px] min-w-0">
              <ResponsiveContainer width="100%" height={270}>
                <BarChart
                  data={branchBreakdown}
                  layout="vertical"
                  margin={{ top: 4, right: 16, left: 4, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" opacity={0.2} horizontal={false} />
                  <XAxis
                    type="number"
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: "#64748b" }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    type="category"
                    dataKey="branch"
                    width={72}
                    tick={{ fontSize: 11, fill: "#64748b" }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "rgba(15, 23, 42, 0.92)",
                      border: "none",
                      borderRadius: "12px",
                      color: "#f8fafc",
                      fontSize: "12px",
                    }}
                  />
                  <Bar dataKey="count" name="Students" radius={[0, 6, 6, 0]} maxBarSize={24}>
                    {branchBreakdown.map((entry, idx) => (
                      <Cell
                        key={entry.branch}
                        fill={BRANCH_COLORS[idx % BRANCH_COLORS.length]}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Recent Events */}
      <div>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            Recent Events
          </h2>
          <Link
            href="/admin/events"
            className="text-blue-600 dark:text-blue-400 text-sm font-medium hover:underline inline-flex items-center gap-1"
          >
            View All <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="glass-panel rounded-2xl overflow-hidden">
          {loading ? (
            <div className="p-10 text-center text-slate-400 text-sm">
              Loading recent events...
            </div>
          ) : recentEvents.length === 0 ? (
            <div className="p-8 text-center text-slate-500 dark:text-slate-400">
              <CalendarDays className="w-12 h-12 mx-auto mb-3 opacity-20" />
              <p>No recent events found. Create one to get started.</p>
              <Link
                href="/admin/events/create"
                className="inline-block mt-4 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-medium transition-colors"
              >
                Create Event
              </Link>
            </div>
          ) : (
            <div className="divide-y divide-slate-200/70 dark:divide-slate-700/60">
              {recentEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-blue-50/40 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2 py-0.5 bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300 text-xs font-bold rounded">
                        {ev.eventId}
                      </span>
                      <span
                        className={`px-2 py-0.5 text-xs font-bold rounded ${
                          STATUS_BADGE[ev.status] || STATUS_BADGE.DRAFT
                        }`}
                      >
                        {ev.status}
                      </span>
                      {ev.registrationOpen && (
                        <span className="px-2 py-0.5 text-xs font-semibold rounded bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400">
                          Self-Reg Open
                        </span>
                      )}
                      {ev.teams > 0 && (
                        <span className="px-2 py-0.5 text-xs font-semibold rounded bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300">
                          {ev.teams} {ev.teams === 1 ? "team" : "teams"}
                        </span>
                      )}
                    </div>

                    <Link
                      href={`/admin/events/${ev.id}`}
                      className="block font-bold text-slate-900 dark:text-white hover:text-blue-600 dark:hover:text-blue-400 transition-colors truncate text-base"
                    >
                      {ev.name}
                    </Link>

                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                      <span className="flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5" />
                        {ev.date} ({ev.startTime} – {ev.endTime})
                      </span>
                      <span className="flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5" />
                        {ev.venue || "TBA"}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-4 shrink-0">
                    <div className="min-w-36">
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="text-slate-500 dark:text-slate-400">
                          {ev.attended}/{ev.registered} present
                        </span>
                        <span className="font-bold text-slate-700 dark:text-slate-200">
                          {ev.rate}%
                        </span>
                      </div>
                      <div className="w-full h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                        <div
                          className="h-1.5 bg-gradient-to-r from-blue-500 to-emerald-500 rounded-full transition-all"
                          style={{ width: `${ev.rate}%` }}
                        />
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <Link
                        href={`/admin/events/${ev.id}/live`}
                        className="px-3 py-1.5 bg-blue-50 dark:bg-blue-900/20 hover:bg-blue-100 dark:hover:bg-blue-900/40 text-blue-700 dark:text-blue-300 rounded-lg text-xs font-semibold transition-colors"
                      >
                        Live
                      </Link>
                      <Link
                        href={`/admin/events/${ev.id}/certificates`}
                        className="px-3 py-1.5 bg-amber-50 dark:bg-amber-900/20 hover:bg-amber-100 dark:hover:bg-amber-900/40 text-amber-700 dark:text-amber-300 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1"
                      >
                        <Award className="w-3.5 h-3.5" /> Certs
                      </Link>
                      <Link
                        href={`/admin/events/${ev.id}`}
                        className="px-3 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-semibold transition-colors"
                      >
                        Manage
                      </Link>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
