import { getMetadataStorage, type ValidationError } from 'class-validator';
import { isMessageKey } from '../i18n/messages.js';
import type { FieldError } from './app.exception.js';

/** Flattens class-validator's error tree. A nested field becomes `items.0.price`. */
export function toFieldErrors(
  errors: ValidationError[],
  parent = '',
): FieldError[] {
  return errors.flatMap(({ target, property, constraints, children }) => [
    ...Object.entries(constraints ?? {}).map(([rule, text]) => ({
      field: parent + property,
      ...toMessage(rule, text),
      params: ruleArguments(target, property, rule),
    })),
    ...toFieldErrors(children ?? [], `${parent}${property}.`),
  ]);
}

function toMessage(
  rule: string,
  text: string,
): Pick<FieldError, 'code' | 'message'> {
  // A DTO may pass one of our keys: @Matches(/.../, { message: 'SOME_KEY' }).
  if (isMessageKey(text)) return { code: text, message: text };
  const key = `validation.${rule}`;
  return {
    code: rule,
    message: isMessageKey(key) ? key : 'validation.invalid',
  };
}

/** `@Min(5)` gives { 0: 5 }. The error itself has them only inside its English text. */
function ruleArguments(
  target: object | undefined,
  property: string,
  rule: string,
) {
  if (!target) return {};
  const metadata = getMetadataStorage()
    .getTargetValidationMetadatas(target.constructor, '', true, false)
    .find((m) => m.propertyName === property && m.name === rule);
  return Object.fromEntries((metadata?.constraints ?? []).entries());
}
