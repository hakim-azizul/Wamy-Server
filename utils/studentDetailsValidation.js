import { readDate, readString } from "./validation.js";

export const PASSPORT_FIELDS = Object.freeze([
  "passport",
  "passportExpiryDate",
  "iqamaExpiryDate",
]);

/** Canonical `user` fields that office roles may edit (room / flat / phone). */
export const OFFICE_USER_FIELDS = Object.freeze(["roomNumber", "flatNumber", "phone"]);

/** Detail-collection fields owned by the office: passport details + academic التقدير (grade). */
export const OFFICE_DETAIL_FIELDS = Object.freeze([...PASSPORT_FIELDS, "grade"]);

/** Fields supervisors/managers may edit: office detail fields + canonical user contact fields. */
export const OFFICE_EDITABLE_FIELDS = Object.freeze([
  ...OFFICE_DETAIL_FIELDS,
  ...OFFICE_USER_FIELDS,
]);

/** Validate office edits to canonical user fields (trim only, non-empty required). */
export function validateOfficeUserFields(fields) {
  const errors = [];
  const value = {};
  for (const field of OFFICE_USER_FIELDS) {
    if (!(field in fields)) continue;
    const raw = fields[field];
    if (typeof raw !== "string" || raw.trim() === "") {
      errors.push(`${field} must be a non-empty string.`);
      continue;
    }
    value[field] = raw.trim();
  }
  return { value, errors };
}

const ENUMS = {
  gender: ["male", "female"],
  currentLevel: ["level_1", "level_2", "level_3", "level_4", "level_5"],
  progressSystem: ["hours", "term"],
};

/** Passport/ID numbers are only trimmed — exact letter casing is preserved. */
const normalizePassport = (value) =>
  typeof value === "string" ? value.trim() : "";

function readEnum(body, field, errors, { required = true } = {}) {
  const value = body?.[field];
  if (value === undefined || value === null || value === "") {
    if (required) errors.push(`${field} is required.`);
    return null;
  }
  if (typeof value !== "string" || !ENUMS[field]?.includes(value)) {
    errors.push(`${field} has an invalid value.`);
    return null;
  }
  return value;
}

function readNullableText(body, field, errors) {
  const value = body?.[field];
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string") {
    errors.push(`${field} must be a string.`);
    return null;
  }
  return value.trim();
}

function readNumber(body, field, errors, { required = true } = {}) {
  const value = body?.[field];
  if (value === undefined || value === null || value === "") {
    if (required) errors.push(`${field} is required.`);
    return null;
  }
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number)) {
    errors.push(`${field} must be a finite number.`);
    return null;
  }
  return number;
}

function readStringArray(body, field, errors, { required = true } = {}) {
  const value = body?.[field];
  if (!Array.isArray(value)) {
    errors.push(`${field} must be an array of strings.`);
    return [];
  }
  const cleaned = value
    .filter((item) => typeof item === "string" && item.trim() !== "")
    .map((item) => item.trim());
  if (required && cleaned.length === 0) {
    errors.push(`${field} must contain at least one value.`);
  }
  return cleaned;
}

function readNullableStringArray(body, field, errors) {
  const value = body?.[field];
  if (value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0)) {
    return null;
  }
  return readStringArray(body, field, errors, { required: false });
}

/** Canonical user-derived fields and the English name are never written from details forms. */
const CANONICAL_USER_FIELDS = new Set([
  "_id", "userId", "email", "name", "fullNameEn", "roomNumber", "flatNumber", "phone",
  "status", "role", "password", "score", "isCompleted", "createdAt", "updatedAt",
]);

/** Permanently removed fields — ignored on writes instead of reviving stale data. */
export const OBSOLETE_DETAIL_FIELDS = new Set([
  "religion", "maritalStatus", "detailedAddress", "personalEmail",
]);

function validatePersonal(body, errors, { canEditPassport }) {
  const value = {
    fullNameAr: readString(body, "fullNameAr", errors),
    universityStudentId: readString(body, "universityStudentId", errors),
    birthDate: readDate(body, "birthDate", errors),
    gender: readEnum(body, "gender", errors),
    nationality: readString(body, "nationality", errors),
    universityEmail: readNullableText(body, "universityEmail", errors),
    emergencyContactName: readString(body, "emergencyContactName", errors),
    emergencyPhone: readString(body, "emergencyPhone", errors),
  };

  // Students cannot modify passport / iqama fields — the server simply omits them.
  if (canEditPassport) {
    const passport = normalizePassport(body?.passport);
    if (!passport) errors.push("passport is required.");
    value.passport = passport;
    value.passportExpiryDate = readDate(body, "passportExpiryDate", errors);
    value.iqamaExpiryDate = readDate(body, "iqamaExpiryDate", errors);
  }
  return value;
}

function validateAcademic(body, errors, { canEditGrade } = {}) {
  const value = {
    universityName: readString(body, "universityName", errors),
    faculty: readString(body, "faculty", errors),
    department: readString(body, "department", errors),
    currentLevel: readEnum(body, "currentLevel", errors),
    currentSemester: readString(body, "currentSemester", errors),
    progressSystem: readEnum(body, "progressSystem", errors),
    completedCredits: readNumber(body, "completedCredits", errors),
    remainingCredits: readNumber(body, "remainingCredits", errors),
    enrollmentDate: readDate(body, "enrollmentDate", errors),
    expectedGraduationDate: readDate(body, "expectedGraduationDate", errors),
    academicAdvisor: readNullableText(body, "academicAdvisor", errors),
    graduationProject: readNullableText(body, "graduationProject", errors),
  };
  // التقدير is office-owned: students never write it and may save with it unset.
  if (canEditGrade) {
    const grade = readString(body, "grade", errors, { required: false });
    if (grade !== undefined) value.grade = grade;
  }
  return value;
}

function validateSkills(body, errors) {
  return {
    languages: readStringArray(body, "languages", errors),
    computerAndProgrammingSkills: readStringArray(body, "computerAndProgrammingSkills", errors),
    softSkills: readStringArray(body, "softSkills", errors),
    artisticTalents: readStringArray(body, "artisticTalents", errors),
    sportsTalents: readStringArray(body, "sportsTalents", errors),
    hobbiesAndInterests: readStringArray(body, "hobbiesAndInterests", errors),
    trainingCourses: readNullableStringArray(body, "trainingCourses", errors),
    professionalCertificates: readNullableStringArray(body, "professionalCertificates", errors),
    practicalExperience: readNullableStringArray(body, "practicalExperience", errors),
  };
}

function validateAchievements(body, errors) {
  return {
    academicAwards: readNullableStringArray(body, "academicAwards", errors),
    competitions: readNullableStringArray(body, "competitions", errors),
    studentActivities: readNullableStringArray(body, "studentActivities", errors),
    volunteering: readNullableStringArray(body, "volunteering", errors),
    publicationsAndResearch: readNullableStringArray(body, "publicationsAndResearch", errors),
  };
}

const VALIDATORS = {
  personal: validatePersonal,
  academic: validateAcademic,
  skills: validateSkills,
  achievements: validateAchievements,
};

export function validateSection(section, body, { actorRole } = {}) {
  const errors = [];
  if (!VALIDATORS[section]) {
    return { value: null, errors: [`Unknown section '${section}'.`] };
  }
  const options = {
    canEditPassport: actorRole !== "student",
    canEditGrade: actorRole !== "student",
  };
  const value = VALIDATORS[section](body ?? {}, errors, options);
  return { value, errors };
}

/**
 * Partial-update validation (office roles). Untouched fields are preserved;
 * `null` clears a value. Passport + التقدير (grade) require an office role via `actorRole`.
 */
const FIELD_KINDS = {
  personal: {
    fullNameAr: "text", passport: "passport",
    passportExpiryDate: "date", iqamaExpiryDate: "date", universityStudentId: "text",
    birthDate: "date", gender: "enum", nationality: "text",
    universityEmail: "nullableText", emergencyContactName: "text", emergencyPhone: "text",
  },
  academic: {
    universityName: "text", faculty: "text", department: "text", currentLevel: "enum",
    currentSemester: "text", grade: "text", progressSystem: "enum",
    completedCredits: "number", remainingCredits: "number",
    enrollmentDate: "date", expectedGraduationDate: "date",
    academicAdvisor: "nullableText", graduationProject: "nullableText",
  },
  skills: {
    languages: "requiredTags", computerAndProgrammingSkills: "requiredTags", softSkills: "requiredTags",
    artisticTalents: "requiredTags", sportsTalents: "requiredTags", hobbiesAndInterests: "requiredTags",
    trainingCourses: "nullableTags", professionalCertificates: "nullableTags", practicalExperience: "nullableTags",
  },
  achievements: {
    academicAwards: "nullableTags", competitions: "nullableTags", studentActivities: "nullableTags",
    volunteering: "nullableTags", publicationsAndResearch: "nullableTags",
  },
};

function coercePartialValue(kind, field, value, errors) {
  if (value === "" || value === null || value === undefined) return null;

  switch (kind) {
    case "text":
    case "nullableText":
      if (typeof value !== "string") {
        errors.push(`${field} must be a string.`);
        return undefined;
      }
      return value.trim() || null;
    case "passport": {
      if (typeof value !== "string") {
        errors.push(`${field} must be a string.`);
        return undefined;
      }
      const passport = normalizePassport(value);
      if (!passport) errors.push(`${field} cannot be empty.`);
      return passport;
    }
    case "date": {
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) {
        errors.push(`${field} must be a valid date.`);
        return undefined;
      }
      return date;
    }
    case "number": {
      const number = typeof value === "number" ? value : Number(value);
      if (!Number.isFinite(number)) {
        errors.push(`${field} must be a finite number.`);
        return undefined;
      }
      return number;
    }
    case "enum":
    case "nullableEnum":
      if (typeof value !== "string" || !ENUMS[field]?.includes(value)) {
        errors.push(`${field} has an invalid value.`);
        return undefined;
      }
      return value;
    case "tags":
    case "requiredTags":
    case "nullableTags": {
      const list = Array.isArray(value)
        ? value
        : typeof value === "string"
          ? value.split(/[،,]/)
          : null;
      if (!list) {
        errors.push(`${field} must be an array of strings.`);
        return undefined;
      }
      const cleaned = list
        .filter((item) => typeof item === "string" && item.trim() !== "")
        .map((item) => item.trim());
      if (kind === "requiredTags" && cleaned.length === 0) {
        errors.push(`${field} must contain at least one value.`);
      }
      return cleaned.length ? cleaned : null;
    }
    default:
      errors.push(`${field} has an unsupported type.`);
      return undefined;
  }
}

export function validatePartialSection(section, fields, { actorRole } = {}) {
  const errors = [];
  const kinds = FIELD_KINDS[section];
  if (!kinds) return { value: null, errors: [`Unknown section '${section}'.`] };

  const input = fields && typeof fields === "object" && !Array.isArray(fields) ? fields : {};
  const value = {};

  for (const [field, raw] of Object.entries(input)) {
    // Silently ignore removed fields so stale clients cannot reintroduce them.
    if (OBSOLETE_DETAIL_FIELDS.has(field)) continue;
    if (CANONICAL_USER_FIELDS.has(field)) {
      errors.push(`${field} belongs to the user record and cannot be edited here.`);
      continue;
    }
    if (OFFICE_DETAIL_FIELDS.includes(field) && actorRole === "student") {
      errors.push(`${field} can only be changed by a supervisor or manager.`);
      continue;
    }
    if (
      actorRole !== "student" &&
      !OFFICE_EDITABLE_FIELDS.includes(field)
    ) {
      errors.push(`${field} is owned by the student and cannot be changed by ${actorRole}.`);
      continue;
    }
    if (!(field in kinds)) {
      errors.push(`${field} is not a field of the '${section}' section.`);
      continue;
    }
    const coerced = coercePartialValue(kinds[field], field, raw, errors);
    if (coerced !== undefined) value[field] = coerced;
  }

  return { value, errors };
}
