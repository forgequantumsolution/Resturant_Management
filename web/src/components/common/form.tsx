'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@astryxdesign/core/Button';
import { DateInput } from '@astryxdesign/core/DateInput';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Grid, GridSpan } from '@astryxdesign/core/Grid';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { Selector } from '@astryxdesign/core/Selector';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Switch } from '@astryxdesign/core/Switch';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { TimeInput } from '@astryxdesign/core/TimeInput';
import * as React from 'react';
import { Controller, useForm, type DefaultValues, type FieldValues, type Path } from 'react-hook-form';
import { toast } from '@/lib/toast';
import type { ZodType } from 'zod';
import { ApiError, errorMessage } from '@/lib/api';

export interface FieldDef<T> {
  name: Path<T> & string;
  label: string;
  type?: 'text' | 'number' | 'email' | 'password' | 'textarea' | 'select' | 'switch' | 'date' | 'time' | 'color' | 'tel';
  options?: { value: string; label: string }[];
  placeholder?: string;
  hint?: string;
  span?: 1 | 2;
  required?: boolean;
  step?: string;
}

interface Props<T extends FieldValues> {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  description?: string;
  schema: ZodType<T>;
  fields: FieldDef<T>[];
  defaultValues: DefaultValues<T>;
  onSubmit: (values: T) => Promise<unknown>;
  submitLabel?: string;
  size?: 'sm' | 'md' | 'lg';
  extra?: React.ReactNode;
}

const WIDTH = { sm: 420, md: 560, lg: 720 };

/** One form control for a field definition, bound to a react-hook-form value. */
export function FieldControl<T>({ f, value, onChange, error }: { f: FieldDef<T>; value: unknown; onChange: (v: unknown) => void; error?: string }) {
  const status = error ? { type: 'error' as const, message: error } : undefined;
  const common = { label: f.label, description: f.hint, isRequired: f.required, status, width: '100%' };
  switch (f.type) {
    case 'textarea':
      return <TextArea {...common} value={String(value ?? '')} onChange={onChange} placeholder={f.placeholder} />;
    case 'select':
      return <Selector {...common} options={f.options ?? []} value={value ? String(value) : undefined} onChange={(v) => onChange(v ?? '')} placeholder={f.placeholder ?? 'Select…'} hasSearch={(f.options?.length ?? 0) > 8} />;
    case 'switch':
      return <Switch label={f.label} description={f.hint} value={!!value} onChange={(c) => onChange(c)} labelSpacing="spread" labelPosition="start" width="100%" />;
    case 'number':
      return <NumberInput {...common} value={value === '' || value == null ? null : Number(value)} onChange={(n) => onChange(Number.isFinite(n) ? n : '')} placeholder={f.placeholder} step={f.step ? Number(f.step) : null} />;
    case 'date':
      return <DateInput {...common} value={(value ? String(value).slice(0, 10) : undefined) as never} onChange={(v) => onChange(v ?? '')} format="date" hasClear={!f.required} />;
    case 'time':
      return <TimeInput {...common} value={(value ? String(value) : undefined) as never} onChange={(v) => onChange(v ?? '')} />;
    default:
      return <TextInput {...common} type={f.type === 'color' ? 'text' : (f.type ?? 'text')} value={String(value ?? '')} onChange={onChange} placeholder={f.placeholder ?? (f.type === 'color' ? '#c8561a' : undefined)} />;
  }
}

/** Config-driven create/edit dialog: RHF + Zod on the client, server field errors mapped back onto inputs. */
export function FormDialog<T extends FieldValues>({ open, onOpenChange, title, description, schema, fields, defaultValues, onSubmit, submitLabel = 'Save', size = 'md', extra }: Props<T>) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const form = useForm<T>({ resolver: zodResolver(schema as any) as never, defaultValues });
  const { handleSubmit, formState, reset, control, setError } = form;
  React.useEffect(() => { if (open) reset(defaultValues); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = handleSubmit(async (values) => {
    try {
      await onSubmit(values);
      onOpenChange(false);
    } catch (e) {
      if (e instanceof ApiError && Array.isArray(e.details)) {
        for (const d of e.details as { path: string; message: string }[]) setError(d.path as Path<T>, { message: d.message });
      }
      toast.error(errorMessage(e));
    }
  });

  return (
    <Dialog isOpen={open} onOpenChange={onOpenChange} width={WIDTH[size]} purpose="form" maxHeight="90dvh">
      <VStack as="form" gap={4} {...{ onSubmit: submit, noValidate: true }}>
        <DialogHeader title={title} subtitle={description} onOpenChange={onOpenChange} />
        <Grid columns={{ minWidth: 220, max: 2 }} gap={4}>
          {fields.map((f) => {
            const wide = f.span === 2 || f.type === 'textarea' || f.type === 'switch';
            const err = (formState.errors as Record<string, { message?: string }>)[f.name]?.message;
            const ctl = <Controller control={control} name={f.name} render={({ field }) => <FieldControl f={f} value={field.value} onChange={field.onChange} error={err} />} />;
            return wide ? <GridSpan key={f.name} columns="full">{ctl}</GridSpan> : <React.Fragment key={f.name}>{ctl}</React.Fragment>;
          })}
          {extra && <GridSpan columns="full">{extra}</GridSpan>}
        </Grid>
        <HStack gap={2} justify="end">
          <Button label="Cancel" variant="ghost" onClick={() => onOpenChange(false)} />
          <Button label={submitLabel} variant="primary" type="submit" isLoading={formState.isSubmitting} />
        </HStack>
      </VStack>
    </Dialog>
  );
}

/** Coerces optional form strings: '' → undefined. */
export const blank = <T,>(v: T) => (v === '' ? undefined : v);
