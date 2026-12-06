import { PageHeader } from '@/components/shared/page-header';
import { SettingsNav } from '@/components/features/settings/settings-nav';

export default function SettingsLayout({ children }: LayoutProps<'/settings'>) {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="Settings" description="Your profile, preferences and notifications." />
      <SettingsNav />
      {children}
    </div>
  );
}
