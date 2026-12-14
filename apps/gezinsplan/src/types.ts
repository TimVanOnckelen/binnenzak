export interface FamilyMember {
  id: string;
  name: string;
  photo?: string;
}

export interface DetailSection {
  id: string;
  title: string;
  content: string;
}

export interface Detail {
  id: string;
  content: string;
  sections?: DetailSection[];
  // When false, this detail is laid out horizontally next to the previous
  // detail instead of starting a new row. Defaults to true (new row).
  startNewRow?: boolean;
}

export interface LifeAspect {
  id: string;
  title: string;
  color: string;
  details: Detail[];
  subAspects?: LifeAspect[]; // Support for nested aspects
  x?: number;
  y?: number;
  // Manual card size override (px). When unset, each dimension is
  // auto-calculated from the detail content.
  width?: number;
  height?: number;
}

export interface FamilyPlan {
  id: string;
  familyMember: FamilyMember;
  aspects: LifeAspect[];
  createdAt: Date;
  updatedAt: Date;
}

export type PageSize = 'A4' | 'A3';
export type PageOrientation = 'landscape' | 'portrait';
