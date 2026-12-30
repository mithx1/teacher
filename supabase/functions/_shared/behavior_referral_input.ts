import { isUuid } from './teacher_operations_input.ts';

const categories = [
  'disruption', 'defiance', 'bullying', 'aggression',
  'property_damage', 'safety', 'repeated_rule_breaking', 'other',
];
const actions = [
  'start_review', 'follow_up', 'close', 'private_note', 'ask_question',
  'add_information', 'mark_arrived', 'mark_returned', 'cancel_visit',
];

export type BehaviorReferralInput =
  | { operation: 'submit'; input: Record<string, unknown> }
  | { operation: 'act'; input: Record<string, unknown> };

const isText = (value: unknown, maximum: number): value is string =>
  typeof value === 'string' && value.length <= maximum;

export function parseBehaviorReferralInput(value: unknown): BehaviorReferralInput | null {
  if (typeof value !== 'object' || value === null) return null;
  const body = value as Record<string, unknown>;

  if (body.operation === 'submit') {
    const {
      referralId, classId, studentId, category, otherCategory, occurredAt,
      location, description, immediateAction, sendToOffice,
    } = body;
    if (
      !isUuid(referralId) || !isUuid(classId) || !isUuid(studentId)
      || typeof category !== 'string' || !categories.includes(category)
      || !isText(occurredAt, 40) || !/^\d{4}-\d{2}-\d{2}T.+(Z|[+-]\d{2}:\d{2})$/.test(occurredAt)
      || Number.isNaN(Date.parse(occurredAt))
      || (otherCategory !== undefined && (!isText(otherCategory, 120)
        || (category !== 'other' && !!otherCategory.trim())))
      || !isText(location, 120) || !location.trim()
      || !isText(description, 4000) || !description.trim()
      || !isText(immediateAction, 2000)
      || typeof sendToOffice !== 'boolean'
    ) return null;
    return {
      operation: 'submit',
      input: {
        referralId, classId, studentId, category, otherCategory, occurredAt,
        location, description, immediateAction, sendToOffice,
      },
    };
  }

  if (body.operation === 'act') {
    const { referralId, eventId, action, note, lastEventId } = body;
    if (
      !isUuid(referralId) || !isUuid(eventId)
      || typeof action !== 'string' || !actions.includes(action)
      || !isText(note, 2000)
      || (action === 'close' && !isUuid(lastEventId))
    ) return null;
    return {
      operation: 'act',
      input: {
        referralId, eventId, action, note,
        ...(action === 'close' ? { lastEventId } : {}),
      },
    };
  }
  return null;
}
