export type ReferralAction =
  | 'start_review' | 'follow_up' | 'close' | 'private_note' | 'ask_question'
  | 'add_information' | 'mark_arrived' | 'mark_returned' | 'cancel_visit';

export interface PilotReferral {
  id: string;
  classId?: string;
  studentId?: string;
  subject: string;
  section: string;
  studentName: string;
  teacherName: string;
  category: string;
  otherCategory?: string | null;
  occurredAt: string;
  location: string;
  description: string;
  immediateAction: string;
  stage: 'submitted' | 'in_review' | 'follow_up' | 'closed';
  visit: 'sent' | 'arrived' | 'returned' | 'cancelled' | null;
  sentAt: string | null;
  waitingForTeacher: boolean;
  events: Array<{
    id: string;
    action: ReferralAction | 'submitted';
    actorName: string;
    note: string;
    occurredAt: string;
  }>;
}

export interface NewPilotReferral {
  referralId: string;
  classId: string;
  studentId: string;
  category: string;
  otherCategory?: string;
  occurredAt: string;
  location: string;
  description: string;
  immediateAction: string;
  sendToOffice: boolean;
}

export const referralCategories: Record<string, string> = {
  disruption: 'Disruption',
  defiance: 'Defiance or non-compliance',
  bullying: 'Bullying or harassment',
  aggression: 'Fighting or physical aggression',
  property_damage: 'Damage to property',
  safety: 'Safety concern',
  repeated_rule_breaking: 'Repeated rule-breaking',
  other: 'Other',
};

export const isStudentOut = (referral: PilotReferral) =>
  referral.visit === 'sent' || referral.visit === 'arrived';
