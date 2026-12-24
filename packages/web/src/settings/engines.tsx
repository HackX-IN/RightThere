// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, Apache-2.0. Changed for RightThere; see NOTICE.
import { SquareTerminal } from "lucide-react";
import { type EngineInfo, useEngines } from "../lib/api.ts";
import { Button } from "../ui/button.tsx";
import { Spinner } from "../ui/spinner.tsx";
import { SettingsGroup, SettingsRow } from "./rows.tsx";

const NAMES: Record<string, string> = { claude: "Claude Code" };

function describe(info: EngineInfo): string {
  switch (info.state) {
    case "ready":
      return `Signed in${info.plan ? `, ${info.plan} plan` : ""}. Version ${info.version}`;
    case "signed_out":
      return "Installed. Run claude auth login in a terminal to sign in.";
    case "not_installed":
      return "Not installed. Get it from code.claude.com, then sign in.";
    case "error":
      return info.message;
  }
}

export function EngineRows() {
  const engines = useEngines();
  return (
    <SettingsGroup
      action={
        <Button
          variant="outline"
          size="sm"
          disabled={engines.isFetching}
          onClick={() => void engines.refetch()}
        >
          {engines.isFetching ? <Spinner /> : null}
          Check again
        </Button>
      }
    >
      {engines.data?.map((info) => (
        <SettingsRow
          key={info.engine}
          icon={<SquareTerminal />}
          label={NAMES[info.engine] ?? info.engine}
          description={describe(info)}
          control={
            <span className="flex items-center gap-2 text-body-sm text-muted-foreground">
              <span
                className={`size-2 rounded-full ${info.state === "ready" ? "bg-success" : "bg-warning"}`}
              />
              {info.state === "ready" ? "Ready" : "Needs you"}
            </span>
          }
        />
      ))}
      {engines.data ? null : (
        <SettingsRow label={engines.isError ? "Could not check your models." : "Checking…"} />
      )}
    </SettingsGroup>
  );
}
