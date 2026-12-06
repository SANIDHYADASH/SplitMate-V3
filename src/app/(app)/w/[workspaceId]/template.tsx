import { PageTransition } from '@/components/shared/motion';

/** Animates the tab content under the workspace header on each tab switch. */
export default function WorkspaceTemplate({ children }: { children: React.ReactNode }) {
  return <PageTransition>{children}</PageTransition>;
}
