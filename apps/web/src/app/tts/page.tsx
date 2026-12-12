import type { Metadata } from "next";

import { TtsStudio } from "src/features/tts/tts-studio";

export const metadata: Metadata = { title: "Text → Speech · Gen AI" };

export default function TtsPage() {
  return <TtsStudio />;
}
