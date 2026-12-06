import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';

export function FormAlert({ message, variant = 'error' }: { message?: string | null; variant?: 'error' | 'success' }) {
  if (!message) return null;
  const Icon = variant === 'error' ? AlertCircle : CheckCircle2;
  return (
    <Alert
      variant={variant === 'error' ? 'destructive' : 'default'}
      className={variant === 'success' ? 'border-success/40 text-success' : undefined}
      role={variant === 'error' ? 'alert' : 'status'}
    >
      <Icon className="size-4" />
      <AlertDescription className={variant === 'success' ? 'text-success' : undefined}>{message}</AlertDescription>
    </Alert>
  );
}
