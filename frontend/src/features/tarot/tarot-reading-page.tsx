import { ArrowLeft } from "lucide-react";
import { WeatherCardRainLayer } from "@/features/weather/weather-card-rain-layer";
import { ButtonLink } from "@/components/ui/button-link";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import type { TarotReadingData } from "@/lib/api-types";
import { TarotReadingView } from "./tarot-reading-view";

/** 一次占卜的详情：从塔罗页的记录里点进来，另一人也能看。 */
export function TarotReadingPageView({
  reading,
  aiEnabled,
}: {
  reading: TarotReadingData;
  aiEnabled: boolean;
}) {
  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6 sm:py-14">
      <PageHeader
        kicker="TAROT READING"
        title={reading.spreadName}
        description={`${reading.authorName} · ${reading.day}`}
      />
      <Card className="mt-8">
        <CardContent className="pt-2">
          <TarotReadingView reading={reading} aiEnabled={aiEnabled} />
        </CardContent>
        <WeatherCardRainLayer />
      </Card>
      <p className="mt-8 text-center">
        <ButtonLink
          href="/tarot"
          variant="ghost"
          className="rounded-full text-pink-dark"
        >
          <ArrowLeft data-icon="inline-start" aria-hidden="true" />
          回到塔罗占卜
        </ButtonLink>
      </p>
    </div>
  );
}
