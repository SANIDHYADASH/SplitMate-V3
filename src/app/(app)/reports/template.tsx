import { PageTransition } from '@/components/shared/motion';

/** Replays the entrance when switching between report types. */
export default function ReportsTemplate({ children }: { children: React.ReactNode }) {
  return <PageTransition>{children}</PageTransition>;
}
