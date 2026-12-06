'use client';

import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { Archive, ArchiveRestore, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { AppIcon } from '@/components/shared/app-icon';
import { FormAlert } from '@/components/shared/form-alert';
import { SubmitButton } from '@/components/shared/submit-button';
import { useServerAction } from '@/hooks/use-server-action';
import { applyActionErrors } from '@/lib/forms';
import { CATEGORY_COLORS, CATEGORY_ICONS, PAYMENT_METHOD_ICONS } from '@/lib/icons';
import { cn } from '@/lib/utils';
import { categorySchema, paymentMethodSchema } from '@/lib/validation/workspaces';
import type { ActionResult } from '@/lib/action-result';
import {
  createCategoryAction,
  createPaymentMethodAction,
  deleteCategoryAction,
  deletePaymentMethodAction,
  setCategoryArchivedAction,
  setPaymentMethodArchivedAction,
  updateCategoryAction,
  updatePaymentMethodAction,
} from '@/server/actions/categories';
import type { Category, PaymentMethod } from '@/server/queries/workspaces';

export function CategoriesManager({
  workspaceId,
  categories,
  paymentMethods,
  canManage,
}: {
  workspaceId: string;
  categories: Category[];
  paymentMethods: PaymentMethod[];
  canManage: boolean;
}) {
  const [dialog, setDialog] = useState<
    { kind: 'category'; item?: Category } | { kind: 'method'; item?: PaymentMethod } | null
  >(null);
  const activeCategories = categories.filter((c) => !c.archived_at);
  const archivedCategories = categories.filter((c) => c.archived_at);
  const activeMethods = paymentMethods.filter((m) => !m.archived_at);
  const archivedMethods = paymentMethods.filter((m) => m.archived_at);

  return (
    <div className="grid gap-8 lg:grid-cols-2">
      <section className="space-y-3" aria-labelledby="categories-heading">
        <div className="flex items-center justify-between gap-3">
          <h2 id="categories-heading" className="text-xl font-semibold tracking-tight">
            Expense categories
          </h2>
          {canManage && (
            <Button size="sm" onClick={() => setDialog({ kind: 'category' })}>
              <Plus className="size-4" /> Add
            </Button>
          )}
        </div>
        <ul className="divide-y rounded-xl border bg-card shadow-elev-1">
          {activeCategories.map((c) => (
            <CategoryRow
              key={c.id}
              category={c}
              canManage={canManage}
              onEdit={() => setDialog({ kind: 'category', item: c })}
            />
          ))}
          {activeCategories.length === 0 && (
            <li className="p-4 text-sm text-muted-foreground">No active categories.</li>
          )}
        </ul>
        {archivedCategories.length > 0 && (
          <>
            <h3 className="pt-2 text-sm font-medium text-muted-foreground">Archived</h3>
            <ul className="divide-y rounded-xl border bg-card opacity-80">
              {archivedCategories.map((c) => (
                <CategoryRow key={c.id} category={c} canManage={canManage} onEdit={() => undefined} />
              ))}
            </ul>
          </>
        )}
      </section>

      <section className="space-y-3" aria-labelledby="methods-heading">
        <div className="flex items-center justify-between gap-3">
          <h2 id="methods-heading" className="text-xl font-semibold tracking-tight">
            Payment methods
          </h2>
          {canManage && (
            <Button size="sm" onClick={() => setDialog({ kind: 'method' })}>
              <Plus className="size-4" /> Add
            </Button>
          )}
        </div>
        <ul className="divide-y rounded-xl border bg-card shadow-elev-1">
          {activeMethods.map((m) => (
            <MethodRow
              key={m.id}
              method={m}
              canManage={canManage}
              onEdit={() => setDialog({ kind: 'method', item: m })}
            />
          ))}
        </ul>
        {archivedMethods.length > 0 && (
          <>
            <h3 className="pt-2 text-sm font-medium text-muted-foreground">Archived</h3>
            <ul className="divide-y rounded-xl border bg-card opacity-80">
              {archivedMethods.map((m) => (
                <MethodRow key={m.id} method={m} canManage={canManage} onEdit={() => undefined} />
              ))}
            </ul>
          </>
        )}
      </section>

      {dialog?.kind === 'category' && (
        <CategoryDialog workspaceId={workspaceId} category={dialog.item} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'method' && (
        <MethodDialog workspaceId={workspaceId} method={dialog.item} onClose={() => setDialog(null)} />
      )}
    </div>
  );
}

function ItemActions({
  label,
  archived,
  onEdit,
  onArchive,
  onDelete,
  deleteNote,
}: {
  label: string;
  archived: boolean;
  onEdit: () => void;
  onArchive: (archived: boolean) => Promise<ActionResult>;
  onDelete: () => Promise<ActionResult>;
  deleteNote: string;
}) {
  const { pending, run } = useServerAction();
  const [confirmDelete, setConfirmDelete] = useState(false);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${label}`} disabled={pending}>
            <MoreHorizontal className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {!archived && (
            <DropdownMenuItem onSelect={onEdit}>
              <Pencil className="size-4" /> Edit
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onSelect={() => run(() => onArchive(!archived))}>
            {archived ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />}
            {archived ? 'Restore' : 'Archive'}
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onSelect={() => setConfirmDelete(true)}>
            <Trash2 className="size-4" /> Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <AlertDialog open={confirmDelete} onOpenChange={(open) => !pending && setConfirmDelete(open)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {label}?</AlertDialogTitle>
            <AlertDialogDescription>{deleteNote}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={pending}
              onClick={async () => {
                await run(onDelete);
                setConfirmDelete(false);
              }}
            >
              Delete
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function CategoryRow({
  category: c,
  canManage,
  onEdit,
}: {
  category: Category;
  canManage: boolean;
  onEdit: () => void;
}) {
  return (
    <li className="flex items-center gap-3 p-3">
      <span
        className="flex size-8 shrink-0 items-center justify-center rounded-md text-white"
        style={{ backgroundColor: c.color }}
      >
        <AppIcon name={c.icon} className="size-4" />
      </span>
      <span className="min-w-0 flex-1 truncate text-sm font-medium">{c.name}</span>
      {c.is_default && <Badge variant="outline">Default</Badge>}
      {canManage && (
        <ItemActions
          label={c.name}
          archived={Boolean(c.archived_at)}
          onEdit={onEdit}
          onArchive={(archived) => setCategoryArchivedAction(c.id, archived)}
          onDelete={() => deleteCategoryAction(c.id)}
          deleteNote="Categories already used by expenses cannot be deleted – archive them instead. Budgets that track this category stop tracking it."
        />
      )}
    </li>
  );
}

function MethodRow({
  method: m,
  canManage,
  onEdit,
}: {
  method: PaymentMethod;
  canManage: boolean;
  onEdit: () => void;
}) {
  return (
    <li className="flex items-center gap-3 p-3">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted">
        <AppIcon name={m.icon} className="size-4" />
      </span>
      <span className="min-w-0 flex-1 truncate text-sm font-medium">{m.name}</span>
      {m.is_system ? (
        <Badge variant="outline">Built-in</Badge>
      ) : (
        canManage && (
          <ItemActions
            label={m.name}
            archived={Boolean(m.archived_at)}
            onEdit={onEdit}
            onArchive={(archived) => setPaymentMethodArchivedAction(m.id, archived)}
            onDelete={() => deletePaymentMethodAction(m.id)}
            deleteNote="Payment methods already used by expenses or settlements cannot be deleted – archive them instead."
          />
        )
      )}
    </li>
  );
}

function IconPicker({
  icons,
  value,
  onChange,
  color,
}: {
  icons: readonly string[];
  value: string;
  onChange: (icon: string) => void;
  color?: string;
}) {
  return (
    <div className="grid grid-cols-8 gap-1.5" role="radiogroup" aria-label="Icon">
      {icons.map((icon) => (
        <button
          key={icon}
          type="button"
          role="radio"
          aria-checked={value === icon}
          aria-label={icon.replace(/-/g, ' ')}
          onClick={() => onChange(icon)}
          className={cn(
            'flex aspect-square items-center justify-center rounded-md border transition-colors hover:bg-accent',
            value === icon && 'border-transparent text-white',
          )}
          style={value === icon ? { backgroundColor: color ?? 'var(--primary)' } : undefined}
        >
          <AppIcon name={icon} className="size-4" />
        </button>
      ))}
    </div>
  );
}

type CategoryValues = z.input<typeof categorySchema>;

function CategoryDialog({
  workspaceId,
  category,
  onClose,
}: {
  workspaceId: string;
  category?: Category;
  onClose: () => void;
}) {
  const [formError, setFormError] = useState<string | null>(null);
  const { pending, run } = useServerAction();
  const form = useForm<CategoryValues, unknown, z.output<typeof categorySchema>>({
    resolver: zodResolver(categorySchema),
    defaultValues: {
      name: category?.name ?? '',
      icon: (CATEGORY_ICONS as readonly string[]).includes(category?.icon ?? '')
        ? (category?.icon as CategoryValues['icon'])
        : 'tag',
      color: category?.color ?? CATEGORY_COLORS[0],
    },
  });
  const color = useWatch({ control: form.control, name: 'color' });

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null);
    const result = await run(() =>
      category ? updateCategoryAction(category.id, values) : createCategoryAction(workspaceId, values),
    );
    if (!result.ok) setFormError(applyActionErrors(result, form.setError));
    else onClose();
  });

  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent>
        <Form {...form}>
          <form onSubmit={onSubmit} noValidate className="space-y-4">
            <DialogHeader>
              <DialogTitle>{category ? 'Edit category' : 'Add category'}</DialogTitle>
              <DialogDescription>Categories organise expenses, budgets and reports.</DialogDescription>
            </DialogHeader>
            <FormAlert message={formError} />
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Name</FormLabel>
                  <FormControl>
                    <Input maxLength={50} autoComplete="off" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="color"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Colour</FormLabel>
                  <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Colour">
                    {CATEGORY_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        role="radio"
                        aria-checked={field.value === c}
                        aria-label={c}
                        onClick={() => field.onChange(c)}
                        className={cn(
                          'size-7 rounded-full ring-offset-2 ring-offset-background transition-shadow',
                          field.value === c && 'ring-2 ring-ring',
                        )}
                        style={{ backgroundColor: c }}
                      />
                    ))}
                  </div>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="icon"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Icon</FormLabel>
                  <IconPicker
                    icons={CATEGORY_ICONS}
                    value={field.value}
                    onChange={field.onChange}
                    color={color}
                  />
                  <FormMessage />
                </FormItem>
              )}
            />
            <DialogFooter>
              <SubmitButton pending={pending} pendingLabel="Saving…">
                {category ? 'Save' : 'Add category'}
              </SubmitButton>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

type MethodValues = z.input<typeof paymentMethodSchema>;

function MethodDialog({
  workspaceId,
  method,
  onClose,
}: {
  workspaceId: string;
  method?: PaymentMethod;
  onClose: () => void;
}) {
  const [formError, setFormError] = useState<string | null>(null);
  const { pending, run } = useServerAction();
  const form = useForm<MethodValues, unknown, z.output<typeof paymentMethodSchema>>({
    resolver: zodResolver(paymentMethodSchema),
    defaultValues: {
      name: method?.name ?? '',
      icon: (PAYMENT_METHOD_ICONS as readonly string[]).includes(method?.icon ?? '')
        ? (method?.icon as MethodValues['icon'])
        : 'wallet',
    },
  });

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null);
    const result = await run(() =>
      method ? updatePaymentMethodAction(method.id, values) : createPaymentMethodAction(workspaceId, values),
    );
    if (!result.ok) setFormError(applyActionErrors(result, form.setError));
    else onClose();
  });

  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent>
        <Form {...form}>
          <form onSubmit={onSubmit} noValidate className="space-y-4">
            <DialogHeader>
              <DialogTitle>{method ? 'Edit payment method' : 'Add payment method'}</DialogTitle>
              <DialogDescription>
                Available to everyone in this workspace in addition to the built-in ones.
              </DialogDescription>
            </DialogHeader>
            <FormAlert message={formError} />
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Name</FormLabel>
                  <FormControl>
                    <Input
                      maxLength={40}
                      autoComplete="off"
                      placeholder="HDFC credit card, Paytm…"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="icon"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Icon</FormLabel>
                  <IconPicker icons={PAYMENT_METHOD_ICONS} value={field.value} onChange={field.onChange} />
                  <FormMessage />
                </FormItem>
              )}
            />
            <DialogFooter>
              <SubmitButton pending={pending} pendingLabel="Saving…">
                {method ? 'Save' : 'Add payment method'}
              </SubmitButton>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
