import { Skeleton } from '@/components/ui/skeleton';

/** Shown while a report loads, so switching reports responds immediately. */
export default function ReportLoading() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading report">
      <div className="space-y-3">
        <div className="flex items-center gap-4">
          <Skeleton className="h-8 w-64" />
          <Skeleton className="h-8 w-44" />
        </div>
        <Skeleton className="h-4 w-80" />
      </div>
      <div className="flex flex-wrap gap-2">
        <Skeleton className="h-9 w-44" />
        <Skeleton className="h-9 w-48" />
      </div>
      <Skeleton className="h-28 rounded-xl" />
      <div className="grid gap-6 xl:grid-cols-2">
        <Skeleton className="h-72 rounded-xl" />
        <Skeleton className="h-72 rounded-xl" />
      </div>
    </div>
  );
}
