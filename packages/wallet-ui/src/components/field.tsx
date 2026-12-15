import { useId, type ComponentProps } from 'react';
import { Input, styled, Text, View } from 'tamagui';

import { Col, Label } from '../primitives';

const FieldHint = styled(Text, {
  name: 'FieldHint',
  fontFamily: '$body',
  fontSize: '$2',
  color: '$mutedForeground',
});

const FieldError = styled(Text, {
  name: 'FieldError',
  fontFamily: '$body',
  fontSize: '$2',
  color: '$destructive',
});

type BaseInputProps = ComponentProps<typeof Input>;

export interface FieldProps extends Omit<BaseInputProps, 'disabled' | 'children'> {
  label: string;
  hint?: string | undefined;
  error?: string | undefined;
  required?: boolean | undefined;
  disabled?: boolean | undefined;
}

/**
 * Labelled single-line text input matching `@cteic/ui-tamagui`'s `Field` API
 * (`label`, `hint`, `error`, `required`, `disabled`) with accessible IDs.
 */
export function Field({
  label,
  hint,
  error,
  required = false,
  disabled = false,
  id,
  ...rest
}: FieldProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const hasError = error !== undefined && error !== '';

  return (
    <Col gap="$1">
      <View flexDirection="row" justifyContent="space-between" alignItems="center">
        <Label nativeID={`${inputId}-label`}>
          {label}
          {required ? ' *' : ''}
        </Label>
      </View>
      <Input
        id={inputId}
        aria-labelledby={`${inputId}-label`}
        aria-invalid={hasError}
        aria-required={required}
        disabled={disabled}
        minHeight="$controlMd"
        backgroundColor={disabled ? '$muted' : '$card'}
        borderColor={hasError ? '$destructive' : '$input'}
        borderStyle={disabled ? 'dashed' : 'solid'}
        borderWidth={1}
        color={disabled ? '$mutedForeground' : '$foreground'}
        fontFamily="$mono"
        fontSize="$3"
        paddingHorizontal="$3"
        {...rest}
      />
      {hasError ? (
        <FieldError role="alert">{error}</FieldError>
      ) : hint !== undefined && hint !== '' ? (
        <FieldHint>{hint}</FieldHint>
      ) : null}
    </Col>
  );
}
