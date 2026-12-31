import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../lib/api.ts";
import { Button } from "../ui/button.tsx";
import { Loader } from "../ui/loader.tsx";
import { SettingsCard, SettingsGroup, SettingsRow } from "./rows.tsx";
import { Speed } from "./speed.tsx";

export function Diagnostics() {
  const facts = useQuery({
    queryKey: ["diagnostics"],
    queryFn: () => api.diagnostics.read(),
    staleTime: 0,
  });
  const [copied, setCopied] = useState(false);
  if (facts.isPending) return <Loader className="my-10" />;
  if (facts.isError) {
    return (
      <p role="alert" className="text-body-sm text-danger">
        RightThere's server did not answer.
      </p>
    );
  }
  const { data } = facts;
  const rows = [
    ["Version", data.version],
    ["System", `${data.system}, Node ${data.node}`],
    ["Running for", `${data.uptimeMinutes} minutes`],
    ["Data folder", data.dataDir],
    ["Database", `${(data.databaseBytes / 1_048_576).toFixed(1)} MB, ${data.messages} messages`],
    [
      "Models",
      data.engines.map(({ name, state }) => `${name}: ${state.replaceAll("_", " ")}`).join(", "),
    ],
    [
      "Tools",
      data.tools
        .map(({ kind, count }) => `${count} ${kind === "builtin" ? "built in" : kind}`)
        .join(", ") || "None",
    ],
  ] as const;
  const text = [...rows.map(([name, value]) => `${name}: ${value}`), "", ...data.reports].join(
    "\n",
  );
  return (
    <>
      <SettingsGroup
        title="This server"
        action={
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true))}
          >
            {copied ? "Copied" : "Copy report"}
          </Button>
        }
      >
        {rows.map(([name, value]) => (
          <SettingsRow
            key={name}
            label={name}
            description={<span className="wrap-anywhere">{value}</span>}
          />
        ))}
      </SettingsGroup>
      <Speed />
      <SettingsGroup title="Last problems">
        <SettingsCard className="max-h-64 overflow-y-auto font-mono text-label whitespace-pre-wrap text-ink-secondary">
          {data.reports.join("\n") || "None since the start."}
        </SettingsCard>
      </SettingsGroup>
    </>
  );
}
