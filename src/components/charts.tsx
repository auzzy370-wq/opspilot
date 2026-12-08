"use client";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { label } from "./badges";

export function VolumeChart({ data }: { data: { date: string; created: number; resolved: number }[] }) {
  const formatted = data.map((d) => ({ ...d, day: d.date.slice(5) }));
  return (
    <ResponsiveContainer width="100%" height={260}>
      <LineChart data={formatted} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
        <XAxis dataKey="day" tick={{ fontSize: 12 }} />
        <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
        <Tooltip />
        <Legend />
        <Line type="monotone" dataKey="created" name="Created" stroke="#4f46e5" strokeWidth={2} dot={false} />
        <Line type="monotone" dataKey="resolved" name="Resolved" stroke="#10b981" strokeWidth={2} dot={false} />
      </LineChart>
    </ResponsiveContainer>
  );
}

const PRIORITY_COLORS: Record<string, string> = {
  URGENT: "#ef4444",
  HIGH: "#f97316",
  MEDIUM: "#0ea5e9",
  LOW: "#94a3b8",
};

export function PriorityChart({ data }: { data: { label: string; count: number }[] }) {
  const order = ["URGENT", "HIGH", "MEDIUM", "LOW"];
  const sorted = [...data].sort((a, b) => order.indexOf(a.label) - order.indexOf(b.label)).map((d) => ({ ...d, name: label(d.label) }));
  return (
    <ResponsiveContainer width="100%" height={240}>
      <BarChart data={sorted} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
        <XAxis dataKey="name" tick={{ fontSize: 12 }} />
        <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
        <Tooltip />
        <Bar dataKey="count" name="Open tickets" radius={[4, 4, 0, 0]}>
          {sorted.map((d) => (
            <Cell key={d.label} fill={PRIORITY_COLORS[d.label] ?? "#6366f1"} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

const CATEGORY_COLORS = ["#6366f1", "#14b8a6", "#f59e0b", "#ec4899", "#94a3b8"];

export function CategoryChart({ data }: { data: { label: string; count: number }[] }) {
  const formatted = data.map((d) => ({ ...d, name: label(d.label) }));
  return (
    <ResponsiveContainer width="100%" height={240}>
      <PieChart>
        <Pie data={formatted} dataKey="count" nameKey="name" innerRadius={55} outerRadius={85} paddingAngle={2}>
          {formatted.map((d, i) => (
            <Cell key={d.label} fill={CATEGORY_COLORS[i % CATEGORY_COLORS.length]} />
          ))}
        </Pie>
        <Tooltip />
        <Legend />
      </PieChart>
    </ResponsiveContainer>
  );
}
