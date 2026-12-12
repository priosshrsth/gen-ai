import type { Metadata } from "next";
import { Suspense } from "react";

import { QuizPage } from "src/features/quiz/quiz-page";

export const metadata: Metadata = { title: "Check-in · Gen AI" };

// Cache Components: `params` is runtime data, so it's read inside a Suspense boundary
// and the page shell prerenders.
export default function QuizRoute({ params }: PageProps<"/quiz/[id]">) {
  return (
    <Suspense>
      <QuizFromParams params={params} />
    </Suspense>
  );
}

async function QuizFromParams({ params }: Pick<PageProps<"/quiz/[id]">, "params">) {
  const { id } = await params;
  return <QuizPage id={id} />;
}
