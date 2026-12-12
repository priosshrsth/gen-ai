import {
  BarChart3,
  Code2,
  Fish,
  Landmark,
  Lightbulb,
  MapPin,
  PenLine,
  Sparkles,
  type LucideIcon,
} from "lucide-react";

// One chat UI, several assistants: each mode has its own API endpoint, saved history and welcome screen.

export interface ChatMode {
  api: string; // API path answering with a UI message stream
  storageKey: string; // localStorage key for this mode's conversations
  heading: string;
  intro: string;
  placeholder: string;
  suggestions: { icon: LucideIcon; title: string; prompt: string }[];
  links: { href: string; label: string }[]; // to the other modes, shown in the sidebar
}

export const CHAT_MODES = {
  chat: {
    api: "/chat",
    storageKey: "gen-ai:chats",
    heading: "How can I help you today?",
    intro: "Ask a question, start a draft, or pick a suggestion below.",
    placeholder: "Message the assistant…",
    suggestions: [
      {
        icon: Lightbulb,
        title: "Explain a concept",
        prompt: "Explain how transformers work in machine learning, in simple terms.",
      },
      {
        icon: Code2,
        title: "Write some code",
        prompt: "Write a TypeScript function that debounces another function, with an example.",
      },
      {
        icon: PenLine,
        title: "Help me write",
        prompt: "Draft a short, friendly email asking my team for feedback on a new design.",
      },
      {
        icon: Sparkles,
        title: "Brainstorm ideas",
        prompt: "Give me 5 creative weekend project ideas to learn something new.",
      },
    ],
    links: [{ href: "/reports", label: "TPWF report analyst" }],
  },
  reports: {
    api: "/reports/chat",
    storageKey: "gen-ai:report-chats",
    heading: "Ask the TPWF annual reports",
    intro:
      "Texas Parks and Wildlife Foundation, 2012–2025. Funding and spending come from the financial statements; impact from the reports' own words, with page citations.",
    placeholder: "Ask about funding, spending or impact…",
    suggestions: [
      {
        icon: Landmark,
        title: "Raised vs. used",
        prompt:
          "How much funding did TPWF receive and how much did it spend each year from 2020 to 2025?",
      },
      {
        icon: MapPin,
        title: "Impact in a region",
        prompt:
          "What has TPWF's impact been on the Gulf Coast? Include the amounts the reports mention.",
      },
      {
        icon: Fish,
        title: "Impact in a field",
        prompt:
          "What has TPWF done for fisheries and oyster reefs, and how much money went into it?",
      },
      {
        icon: BarChart3,
        title: "Spending by program",
        prompt: "How has spending on game wardens changed over the years?",
      },
    ],
    links: [{ href: "/", label: "General chat" }],
  },
} satisfies Record<string, ChatMode>;

export type ChatModeId = keyof typeof CHAT_MODES;
