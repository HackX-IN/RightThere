import {
  Blocks,
  CalendarClock,
  Globe,
  type LucideIcon,
  Mail,
  NotebookPen,
  Palette,
  Video,
} from "lucide-react";
import type { ReactNode } from "react";
import {
  siAirtable,
  siAnthropic,
  siAsana,
  siAtlassian,
  siCalendly,
  siClaude,
  siClickup,
  siCloudflare,
  siDiscord,
  siDropbox,
  siElevenlabs,
  siFigma,
  siGithub,
  siGoogledocs,
  siGooglegemini,
  siGooglemeet,
  siGooglesheets,
  siHubspot,
  siHuggingface,
  siIntercom,
  siLinear,
  siMiro,
  siMixpanel,
  siNeon,
  siNetlify,
  siNotion,
  siOpenrouter,
  siPosthog,
  siSentry,
  siStripe,
  siSupabase,
  siTelegram,
  siTicktick,
  siTodoist,
  siTrello,
  siVercel,
  siWebflow,
  siWix,
  siZapier,
} from "simple-icons";
import { cn } from "../lib/utils.ts";

/**
 * Marks of the services that RightThere connects to, only to say which service is meant. They belong
 * to their owners. Most come from Simple Icons (CC0 1.0).
 */
const plain = ({ path }: { path: string }, color = "currentColor") => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path fill={color} d={path} />
  </svg>
);

const LOGOS: Record<string, ReactNode> = {
  gmail: (
    <svg viewBox="52 42 88 66" aria-hidden="true">
      <path fill="#4285f4" d="M58 108h14V74L52 59v43c0 3.32 2.69 6 6 6" />
      <path fill="#34a853" d="M120 108h14c3.32 0 6-2.69 6-6V59l-20 15" />
      <path fill="#fbbc04" d="M120 48v26l20-15v-8c0-7.42-8.47-11.65-14.4-7.2" />
      <path fill="#ea4335" d="M72 74V48l24 18 24-18v26L96 92" />
      <path fill="#c5221f" d="M52 51v8l20 15V48l-5.6-4.2c-5.94-4.45-14.4-.22-14.4 7.2" />
    </svg>
  ),
  calendar: (
    <svg viewBox="0 0 200 200" aria-hidden="true">
      <path fill="#fff" d="M47.4 47.4h105.2v105.2H47.4z" />
      <path fill="#ea4335" d="m152.6 200 47.4-47.4h-47.4z" />
      <path fill="#fbbc04" d="M200 47.4h-47.4v105.2H200z" />
      <path fill="#34a853" d="M152.6 152.6H47.4V200h105.2z" />
      <path fill="#188038" d="M0 152.6v31.6C0 192.9 7.1 200 15.8 200h31.6v-47.4z" />
      <path fill="#1967d2" d="M200 47.4V15.8C200 7.1 192.9 0 184.2 0h-31.6v47.4z" />
      <path fill="#4285f4" d="M15.8 0C7.1 0 0 7.1 0 15.8v136.8h47.4V47.4h105.2V0z" />
      <text
        x="100"
        y="126"
        textAnchor="middle"
        fontSize="74"
        fontWeight="600"
        fill="#4285f4"
        fontFamily="var(--font-sans)"
      >
        31
      </text>
    </svg>
  ),
  drive: (
    <svg viewBox="0 0 87.3 78" aria-hidden="true">
      <path
        fill="#0066da"
        d="m6.6 66.85 3.85 6.65c.8 1.4 1.95 2.5 3.3 3.3L27.5 53H0c0 1.55.4 3.1 1.2 4.5z"
      />
      <path
        fill="#00ac47"
        d="M43.65 25 29.9 1.2c-1.35.8-2.5 1.9-3.3 3.3l-25.4 44A9 9 0 0 0 0 53h27.5z"
      />
      <path
        fill="#ea4335"
        d="M73.55 76.8c1.35-.8 2.5-1.9 3.3-3.3l1.6-2.75 7.65-13.25c.8-1.4 1.2-2.95 1.2-4.5H59.798l5.852 11.5z"
      />
      <path
        fill="#00832d"
        d="M43.65 25 57.4 1.2C56.05.4 54.5 0 52.9 0H34.4c-1.6 0-3.15.45-4.5 1.2z"
      />
      <path
        fill="#2684fc"
        d="M59.8 53H27.5L13.75 76.8c1.35.8 2.9 1.2 4.5 1.2h50.8c1.6 0 3.15-.45 4.5-1.2z"
      />
      <path
        fill="#ffba00"
        d="m73.4 26.5-12.7-22c-.8-1.4-1.95-2.5-3.3-3.3L43.65 25 59.8 53h27.45c0-1.55-.4-3.1-1.2-4.5z"
      />
    </svg>
  ),
  slack: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#E01E5A"
        d="M5.042 15.165a2.528 2.528 0 0 1-2.52 2.523A2.528 2.528 0 0 1 0 15.165a2.527 2.527 0 0 1 2.522-2.52h2.52v2.52zM6.313 15.165a2.527 2.527 0 0 1 2.521-2.52 2.527 2.527 0 0 1 2.521 2.52v6.313A2.528 2.528 0 0 1 8.834 24a2.528 2.528 0 0 1-2.521-2.522v-6.313z"
      />
      <path
        fill="#36C5F0"
        d="M8.834 5.042a2.528 2.528 0 0 1-2.521-2.52A2.528 2.528 0 0 1 8.834 0a2.528 2.528 0 0 1 2.521 2.522v2.52H8.834zM8.834 6.313a2.528 2.528 0 0 1 2.521 2.521 2.528 2.528 0 0 1-2.521 2.521H2.522A2.528 2.528 0 0 1 0 8.834a2.528 2.528 0 0 1 2.522-2.521h6.312z"
      />
      <path
        fill="#2EB67D"
        d="M18.956 8.834a2.528 2.528 0 0 1 2.522-2.521A2.528 2.528 0 0 1 24 8.834a2.528 2.528 0 0 1-2.522 2.521h-2.522V8.834zM17.688 8.834a2.528 2.528 0 0 1-2.523 2.521 2.527 2.527 0 0 1-2.52-2.521V2.522A2.527 2.527 0 0 1 15.165 0a2.528 2.528 0 0 1 2.523 2.522v6.312z"
      />
      <path
        fill="#ECB22E"
        d="M15.165 18.956a2.528 2.528 0 0 1 2.523 2.522A2.528 2.528 0 0 1 15.165 24a2.527 2.527 0 0 1-2.52-2.522v-2.522h2.52zM15.165 17.688a2.527 2.527 0 0 1-2.52-2.523 2.526 2.526 0 0 1 2.52-2.52h6.313A2.527 2.527 0 0 1 24 15.165a2.528 2.528 0 0 1-2.522 2.523h-6.313z"
      />
    </svg>
  ),
  openai: plain({
    path: "M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 5.7718-4.2058 5.9894 5.9894 0 0 0 3.9977-2.9001 6.0557 6.0557 0 0 0-.7475-7.0729zm-9.022 12.6081a4.4755 4.4755 0 0 1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 .3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 .038.052v5.5826a4.504 4.504 0 0 1-4.4945 4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-3.0137l.142.0852 4.783 2.7582a.7712.7712 0 0 0 .7806 0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 19.9502a4.4992 4.4992 0 0 1-6.1408-1.6464zM2.3408 7.8956a4.485 4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 4.504 0 0 1 2.3408 7.872zm16.5963 3.8558L13.1038 8.364 15.1192 7.2a.0757.0757 0 0 1 .071 0l4.8303 2.7913a4.4944 4.4944 0 0 1-.6765 8.1042v-5.6772a.79.79 0 0 0-.407-.667zm2.0107-3.0231l-.142-.0852-4.7735-2.7818a.7759.7759 0 0 0-.7854 0L9.409 9.2297V6.8974a.0662.0662 0 0 1 .0284-.0615l4.8303-2.7866a4.4992 4.4992 0 0 1 6.6802 4.66zM8.3065 12.863l-2.02-1.1638a.0804.0804 0 0 1-.038-.0567V6.0742a4.4992 4.4992 0 0 1 7.3757-3.4537l-.142.0805L8.704 5.459a.7948.7948 0 0 0-.3927.6813zm1.0976-2.3654l2.602-1.4998 2.6069 1.4998v2.9994l-2.5974 1.4997-2.6067-1.4997Z",
  }),
  notion: plain(siNotion),
  linear: plain(siLinear, "#5e6ad2"),
  atlassian: plain(siAtlassian, "#2684ff"),
  clickup: plain(siClickup, "#7b68ee"),
  airtable: plain(siAirtable, "#18bfff"),
  intercom: plain(siIntercom),
  miro: plain(siMiro),
  vercel: plain(siVercel),
  sentry: plain(siSentry),
  todoist: plain(siTodoist, "#e44332"),
  ticktick: plain(siTicktick, "#4772fa"),
  calendly: plain(siCalendly, "#006bff"),
  dropbox: plain(siDropbox, "#0061ff"),
  zapier: plain(siZapier, "#ff4f00"),
  webflow: plain(siWebflow, "#146ef5"),
  wix: plain(siWix),
  supabase: plain(siSupabase, "#3fcf8e"),
  neon: plain(siNeon, "#34d59a"),
  netlify: plain(siNetlify, "#05bdba"),
  cloudflare: plain(siCloudflare, "#f38020"),
  stripe: plain(siStripe, "#635bff"),
  posthog: plain(siPosthog),
  mixpanel: plain(siMixpanel, "#7856ff"),
  huggingface: plain(siHuggingface, "#ffd21e"),
  monday: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 17 7 8M10 17l4-9" stroke="#ff3d57" strokeWidth="4" strokeLinecap="round" />
      <path d="m10 17 4-9" stroke="#ffcb00" strokeWidth="4" strokeLinecap="round" />
      <circle cx="19.5" cy="17" r="2.2" fill="#00ca72" />
    </svg>
  ),
  // A word that nobody could read this small.
  calcom: <CalendarClock className="text-ink-secondary" strokeWidth={1.75} />,
  googledocs: plain(siGoogledocs, "#4285f4"),
  googlesheets: plain(siGooglesheets, "#34a853"),
  asana: plain(siAsana, "#f06a6a"),
  trello: plain(siTrello, "#0c66e4"),
  hubspot: plain(siHubspot, "#ff7a59"),
  discord: plain(siDiscord, "#5865f2"),
  zoom: <Video className="text-ink-secondary" strokeWidth={1.75} />,
  figma: plain(siFigma, "#f24e1e"),
  // Their marks are not free to use.
  outlook: <Mail className="text-ink-secondary" strokeWidth={1.75} />,
  composio: <Blocks className="text-ink-secondary" strokeWidth={1.75} />,
  canva: <Palette className="text-ink-secondary" strokeWidth={1.75} />,
  granola: <NotebookPen className="text-ink-secondary" strokeWidth={1.75} />,
  github: plain(siGithub),
  telegram: plain(siTelegram, "#26a5e4"),
  claude: plain(siClaude, "#d97757"),
  anthropic: plain(siAnthropic),
  gemini: plain(siGooglegemini, "#8e75b2"),
  openrouter: plain(siOpenrouter, "#94a3b8"),
  elevenlabs: plain(siElevenlabs),
  meet: plain(siGooglemeet, "#00897b"),
};

/** The mark of a service on a tile, or a plain icon for anything without one. */
export function AppLogo({
  id,
  fallback: Fallback = Globe,
  className,
}: {
  id?: string | undefined;
  fallback?: LucideIcon;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid size-9 shrink-0 place-items-center rounded-[10px] bg-ink/[0.06] text-ink [&_svg]:size-5",
        className,
      )}
    >
      {(id && LOGOS[id]) || <Fallback className="text-ink-secondary" strokeWidth={1.75} />}
    </span>
  );
}
