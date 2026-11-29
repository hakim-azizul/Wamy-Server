import { Router } from "express";
import { SECTION_KEYS } from "../db.js";
import { isManagerOrSupervisor, isStudent, verifyUser } from "../middleware.js";
import {
  getStudentBundle,
  isStudentAccount,
  patchStudentSection,
  upsertStudentSection,
} from "../services/studentDetails.js";
import { updateUserOfficeFields } from "../services/users.js";
import {
  OFFICE_USER_FIELDS,
  PASSPORT_FIELDS,
  validateOfficeUserFields,
  validatePartialSection,
  validateSection,
} from "../utils/studentDetailsValidation.js";
import { isValidObjectId } from "../utils/validation.js";

const router = Router();

function validationError(res, errors) {
  return res.status(400).json({ error: "ValidationError", message: errors.join(" ") });
}

/** Student: own 4-section bundle with completion summary. */
router.get("/me", verifyUser, isStudent, async (req, res) => {
  try {
    return res.json(await getStudentBundle(req.userId));
  } catch (err) {
    console.error("Get own details failed:", err);
    return res.status(500).json({ error: "InternalServerError", message: "Could not load details." });
  }
});

/** Manager/supervisor: any student's bundle; a student may only request their own id. */
router.get("/:userId", verifyUser, async (req, res) => {
  const { userId } = req.params;
  if (!isValidObjectId(userId)) return validationError(res, ["Invalid student id."]);

  if (req.user.role === "student" && userId !== req.userId) {
    return res.status(403).json({ error: "Forbidden", message: "You may only view your own details." });
  }

  try {
    if (!(await isStudentAccount(userId))) {
      return res.status(404).json({ error: "NotFound", message: "Student account not found." });
    }
    return res.json(await getStudentBundle(userId));
  } catch (err) {
    console.error("Get student details failed:", err);
    return res.status(500).json({ error: "InternalServerError", message: "Could not load details." });
  }
});

/** Student: upsert one of the four sections; passport/iqama fields are blocked server-side. */
router.put("/:section", verifyUser, isStudent, async (req, res) => {
  const { section } = req.params;
  if (!SECTION_KEYS.includes(section)) {
    return validationError(res, [`Unknown section '${section}'.`]);
  }

  // Students cannot write passport number / passport expiry / iqama expiry.
  const { value, errors } = validateSection(section, req.body, {
    actorRole: req.user.role,
  });
  if (errors.length) return validationError(res, errors);

  try {
    const saved = await upsertStudentSection(req.userId, section, value);
    const bundle = await getStudentBundle(req.userId);
    return res.json({ section: saved, completionSummary: bundle.completionSummary });
  } catch (err) {
    console.error("Save student section failed:", err);
    return res.status(500).json({ error: "InternalServerError", message: "Could not save section." });
  }
});

/**
 * Manager/supervisor: partial edit of office-managed fields.
 * Body: { section: 'personal'|'academic', fields: { onlyChangedKeys: ... } }.
 * `personal` accepts passport fields; `academic` accepts التقدير (grade);
 * room/flat/phone are written to the canonical user doc. Student-owned fields
 * and canonical account fields are rejected. `null` clears a value.
 */
router.patch("/:userId/details", verifyUser, isManagerOrSupervisor, async (req, res) => {
  const { userId } = req.params;
  if (!isValidObjectId(userId)) return validationError(res, ["Invalid student id."]);

  if (!(await isStudentAccount(userId))) {
    return res.status(404).json({ error: "NotFound", message: "Student account not found." });
  }

  const { section, fields } = req.body ?? {};
  const input =
    fields && typeof fields === "object" && !Array.isArray(fields) ? fields : {};

  // Strict field-level ownership: passport fields live in `personal`, التقدير
  // (grade) lives in `academic`, and room/flat/phone live on the canonical user.
  const detailFields =
    section === "personal"
      ? PASSPORT_FIELDS
      : section === "academic"
        ? ["grade"]
        : [];
  const allowedFields = [...detailFields, ...OFFICE_USER_FIELDS];
  const suppliedFields = Object.keys(input);
  const forbidden = suppliedFields.filter(
    (field) => !allowedFields.includes(field),
  );
  if (detailFields.length === 0 || forbidden.length > 0) {
    return res.status(403).json({
      error: "Forbidden",
      message:
        "Supervisors and managers may only edit office-managed fields (passport number/expiry, iqama expiry, التقدير/grade, room number, flat number, phone). Student-owned fields are edited by the student.",
    });
  }
  if (suppliedFields.length === 0) {
    return validationError(res, ["No editable office fields were supplied."]);
  }

  const detailInput = Object.fromEntries(
    suppliedFields
      .filter((field) => !OFFICE_USER_FIELDS.includes(field))
      .map((field) => [field, input[field]]),
  );
  const { value: userValues, errors: userErrors } = validateOfficeUserFields(input);
  const { value: detailValues, errors: detailErrors } = validatePartialSection(
    section,
    detailInput,
    { actorRole: req.user.role },
  );
  const errors = [...userErrors, ...detailErrors];
  if (errors.length) return validationError(res, errors);

  try {
    let saved = null;
    if (Object.keys(detailValues).length > 0) {
      saved = (await patchStudentSection(userId, section, detailValues)).section;
    }
    if (Object.keys(userValues).length > 0) {
      await updateUserOfficeFields(userId, userValues);
    }
    const bundle = await getStudentBundle(userId);
    return res.json({ section: saved, ...bundle });
  } catch (err) {
    console.error("Patch office fields failed:", err);
    return res.status(500).json({ error: "InternalServerError", message: "Could not update office fields." });
  }
});

export default router;
