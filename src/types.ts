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
}

export interface LifeAspect {
  id: string;
  title: string;
  color: string;
  details: Detail[];
  subAspects?: LifeAspect[]; // Support for nested aspects
  x?: number;
  y?: number;
}

export interface FamilyPlan {
  id: string;
  familyMember: FamilyMember;
  aspects: LifeAspect[];
  createdAt: Date;
  updatedAt: Date;
}
