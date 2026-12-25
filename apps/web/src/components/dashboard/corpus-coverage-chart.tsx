'use client';

import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts';
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig
} from '@/components/ui/chart';

export type CoverageBucket = {
  label: string;
  indexed: number;
  reference: number;
};

export function CorpusCoverageChart({
  data,
  locale
}: {
  data: CoverageBucket[];
  locale: string;
}) {
  const ar = locale === 'ar';
  const chartConfig = {
    indexed: {
      label: ar ? 'الآيات المفهرسة' : 'Indexed verses',
      color: 'var(--chart-1)'
    },
    reference: {
      label: ar ? 'إجمالي المرجع' : 'Reference total',
      color: 'var(--chart-2)'
    }
  } satisfies ChartConfig;

  return (
    <ChartContainer config={chartConfig} className="h-[290px] w-full">
      <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} strokeDasharray="3 3" />
        <XAxis
          dataKey="label"
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          fontSize={11}
        />
        <YAxis
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          width={44}
          fontSize={11}
        />
        <ChartTooltip content={<ChartTooltipContent indicator="dot" />} />
        <ChartLegend content={<ChartLegendContent />} />
        <Bar dataKey="reference" fill="var(--color-reference)" radius={[4, 4, 0, 0]} opacity={0.35} />
        <Bar dataKey="indexed" fill="var(--color-indexed)" radius={[4, 4, 0, 0]} />
      </BarChart>
    </ChartContainer>
  );
}
