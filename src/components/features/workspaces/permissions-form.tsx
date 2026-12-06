'use client';

import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel } from '@/components/ui/form';
import { Switch } from '@/components/ui/switch';
import { SubmitButton } from '@/components/shared/submit-button';
import { useServerAction } from '@/hooks/use-server-action';
import { permissionsSchema, type PermissionsInput } from '@/lib/validation/workspaces';
import { updatePermissionsAction } from '@/server/actions/workspaces';

const FIELDS: Array<{ name: keyof PermissionsInput; label: string; description: string }> = [
  {
    name: 'members_can_add_guests',
    label: 'Members can add guests',
    description: 'Add people without an account.',
  },
  {
    name: 'members_can_edit_any_expense',
    label: 'Members can edit any expense',
    description: 'Otherwise members edit only expenses they created or paid.',
  },
  {
    name: 'members_can_delete_own_expense',
    label: 'Members can delete their own expenses',
    description: 'Expenses they created or paid.',
  },
  {
    name: 'members_can_record_settlements',
    label: 'Members can record settlements',
    description: 'Record payments that settle balances.',
  },
  {
    name: 'members_can_manage_budgets',
    label: 'Members can manage budgets',
    description: 'Create and edit workspace budgets.',
  },
  {
    name: 'members_can_view_reports',
    label: 'Members can view reports',
    description: 'Reports and exports.',
  },
  {
    name: 'members_can_manage_categories',
    label: 'Members can manage categories',
    description: 'Expense categories and payment methods.',
  },
  {
    name: 'admins_can_manage_members',
    label: 'Admins can manage members',
    description: 'Invite, approve join requests, remove members and change the join code.',
  },
];

export function PermissionsForm({
  workspaceId,
  initial,
  editable,
}: {
  workspaceId: string;
  initial: PermissionsInput;
  editable: boolean;
}) {
  const { pending, run } = useServerAction();
  const form = useForm<PermissionsInput>({
    resolver: zodResolver(permissionsSchema),
    defaultValues: initial,
  });

  const onSubmit = form.handleSubmit(async (values) => {
    const result = await run(() => updatePermissionsAction(workspaceId, values));
    if (result.ok) form.reset(values);
  });

  return (
    <Form {...form}>
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <fieldset disabled={!editable || pending} className="divide-y">
          {FIELDS.map((f) => (
            <FormField
              key={f.name}
              control={form.control}
              name={f.name}
              render={({ field }) => (
                <FormItem className="flex items-center justify-between gap-4 py-3 first:pt-0">
                  <div className="space-y-0.5">
                    <FormLabel>{f.label}</FormLabel>
                    <FormDescription>{f.description}</FormDescription>
                  </div>
                  <FormControl>
                    <Switch
                      checked={field.value}
                      onCheckedChange={field.onChange}
                      disabled={!editable || pending}
                    />
                  </FormControl>
                </FormItem>
              )}
            />
          ))}
        </fieldset>
        {editable && (
          <SubmitButton pending={pending} pendingLabel="Saving…" disabled={!form.formState.isDirty}>
            Save permissions
          </SubmitButton>
        )}
      </form>
    </Form>
  );
}
