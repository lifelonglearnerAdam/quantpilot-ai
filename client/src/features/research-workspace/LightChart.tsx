import { useEffect, useRef } from 'react';
import { BarChart, CandlestickChart, LineChart } from 'echarts/charts';
import {
  DataZoomComponent,
  GridComponent,
  LegendComponent,
  MarkAreaComponent,
  MarkLineComponent,
  TooltipComponent,
} from 'echarts/components';
import { init, use as registerComponents, type EChartsCoreOption } from 'echarts/core';
import { CanvasRenderer } from 'echarts/renderers';

registerComponents([
  LineChart,
  BarChart,
  CandlestickChart,
  GridComponent,
  LegendComponent,
  MarkAreaComponent,
  MarkLineComponent,
  TooltipComponent,
  DataZoomComponent,
  CanvasRenderer,
]);

interface LightChartProps {
  option: Record<string, unknown>;
  height: number;
  className?: string;
}

export default function LightChart({ option, height, className }: LightChartProps) {
  const elementRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!elementRef.current) return undefined;
    const chart = init(elementRef.current, undefined, { renderer: 'canvas' });
    chart.setOption(option as EChartsCoreOption, { notMerge: true, lazyUpdate: true });
    const observer = new ResizeObserver(() => chart.resize());
    observer.observe(elementRef.current);
    return () => {
      observer.disconnect();
      chart.dispose();
    };
  }, [option]);

  return (
    <div
      ref={elementRef}
      className={className}
      style={{ width: '100%', height }}
      role="img"
      aria-label="量化研究图表"
    />
  );
}
