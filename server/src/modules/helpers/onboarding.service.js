// Helper sign-up: document uploads, application, admin review, and deletion of rejected applicants' files.
import { randomUUID } from 'node:crypto';
import {
  allowedContentTypes,
  DOCUMENT_KINDS,
  HELPER_VERIFICATION_STATUS,
  ID_TYPE_COPY,
  REQUIRED_DOCUMENT_KINDS,
} from '@antmigo/shared';
import { addSeconds } from '../../lib/clock.js';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors.js';
import { sniffFileType } from '../../lib/fileType.js';
import { DeviceToken } from '../../models/DeviceToken.js';
import { DocumentAccessLog } from '../../models/DocumentAccessLog.js';
import { Helper } from '../../models/Helper.js';
import { helperRejectedEmail, helperRejectedPush, helperVerifiedEmail, helperVerifiedPush } from '../notifications/templates.js';
import { DOCUMENT_FIELDS } from './views.js';

const { PENDING, VERIFIED, REJECTED } = HELPER_VERIFICATION_STATUS;
const DAY_SECONDS = 24 * 60 * 60;
const ID_KINDS = [DOCUMENT_KINDS.ID_FRONT, DOCUMENT_KINDS.ID_BACK];

const signupClosed = () => forbidden('HELPER_SIGNUP_CLOSED', 'Helper sign-up is not open yet.');
const underReview = () => conflict('APPLICATION_UNDER_REVIEW', 'Your application is under review. You can change it after the review.');
const alreadyVerified = () => conflict('ALREADY_VERIFIED', 'Your account is already verified.');

/** Throws if the helper may not change their application right now. */
function assertEditable(helper) {
  if (helper.verificationStatus === VERIFIED) throw alreadyVerified();
  if (helper.verificationStatus === PENDING && helper.appliedAt) throw underReview();
}

/**
 * @param {object} deps
 * @param {ReturnType<import('../../config.js').loadConfig>} deps.config
 * @param {import('../../lib/clock.js').Clock} deps.clock
 * @param {import('../../providers/storage/index.js').StorageProvider} deps.storage
 * @param {import('../../providers/email/index.js').EmailProvider} deps.email
 * @param {import('../../providers/push/index.js').PushProvider} deps.push
 * @param {import('pino').Logger} deps.logger
 */
export function createOnboardingService({ config, clock, storage, email, push, logger }) {
  const assertSignupOpen = () => {
    if (!config.helperSignupOpen) throw signupClosed();
  };

  const assertIdTypeAllowed = (idType) => {
    if (!config.allowedIdTypes.includes(idType)) {
      throw badRequest('ID_TYPE_NOT_ALLOWED', 'This ID type is not accepted. Please choose another.', {
        details: { allowedIdTypes: config.allowedIdTypes },
      });
    }
  };

  async function loadHelper(helperId) {
    const helper = await Helper.findById(helperId).lean();
    if (!helper) throw notFound('HELPER_NOT_FOUND', 'Helper not found');
    return helper;
  }

  async function deleteQuietly(key) {
    try {
      await storage.delete(key);
    } catch (err) {
      logger.error({ err, kind: 'storage_delete_failed' }, 'Could not delete a stored file');
    }
  }

  async function notify(helper, emailMessage, pushMessage) {
    const jobs = [];
    if (helper.email) jobs.push(email.send({ to: helper.email, ...emailMessage }));
    const tokens = (await DeviceToken.find({ userId: helper._id, role: 'helper' }).lean()).map((d) => d.token);
    if (tokens.length) jobs.push(push.send({ tokens, ...pushMessage }));
    // The decision is already saved; a failed notification is logged, not returned as an error.
    for (const result of await Promise.allSettled(jobs)) {
      if (result.status === 'rejected') logger.error({ err: result.reason, helperId: String(helper._id) }, 'Notification failed');
    }
  }

  return {
    assertSignupOpen,

    /**
     * Store one document for the signed-in helper, replacing any earlier file of that kind.
     *
     * @param {string} helperId
     * @param {string} kind  selfie | id_front | id_back
     * @param {{ buffer: Buffer, size: number } | undefined} file
     * @param {string | undefined} idType  Required for ID documents.
     */
    async uploadDocument(helperId, kind, file, idType) {
      assertSignupOpen();
      if (!DOCUMENT_FIELDS[kind]) throw notFound('DOCUMENT_KIND_UNKNOWN', 'Unknown document type');
      const helper = await loadHelper(helperId);
      assertEditable(helper);
      if (!file?.buffer?.length) throw badRequest('FILE_REQUIRED', 'Please choose a file to upload.');

      const isIdDocument = ID_KINDS.includes(kind);
      if (isIdDocument) {
        if (!idType) throw badRequest('ID_TYPE_REQUIRED', 'Choose your ID type before uploading it.');
        assertIdTypeAllowed(idType);
      }

      const sniffed = sniffFileType(file.buffer);
      const allowed = allowedContentTypes(kind, isIdDocument ? idType : undefined);
      if (!sniffed || !allowed.includes(sniffed.contentType)) {
        const imagesOnly = !allowed.includes('application/pdf');
        throw badRequest(
          'FILE_TYPE_NOT_ALLOWED',
          imagesOnly ? 'Please upload a photo or screenshot (JPEG, PNG or WebP).' : 'Please upload a photo (JPEG, PNG or WebP) or a PDF.',
          { details: { allowedContentTypes: allowed } },
        );
      }

      const key = `helpers/${helperId}/${kind}-${randomUUID()}.${sniffed.ext}`;
      await storage.put(key, file.buffer, { contentType: sniffed.contentType });

      const field = DOCUMENT_FIELDS[kind];
      const stored = {
        key,
        contentType: sniffed.contentType,
        size: file.buffer.length,
        uploadedAt: clock.now(),
        ...(isIdDocument && { idType }),
      };
      const update = { $set: { [`documents.${field}`]: stored } };

      // Both sides of an ID must be the same ID type: switching type drops the other side.
      const otherSide = isIdDocument ? DOCUMENT_FIELDS[kind === DOCUMENT_KINDS.ID_FRONT ? DOCUMENT_KINDS.ID_BACK : DOCUMENT_KINDS.ID_FRONT] : null;
      const staleOther = otherSide && helper.documents?.[otherSide]?.idType !== idType ? helper.documents?.[otherSide] : null;
      if (staleOther) update.$unset = { [`documents.${otherSide}`]: '' };

      const saved = await Helper.findOneAndUpdate(
        { _id: helperId, $or: [{ verificationStatus: REJECTED }, { verificationStatus: PENDING, appliedAt: null }] },
        update,
        { returnDocument: 'after' },
      ).lean();
      if (!saved) {
        await deleteQuietly(key);
        throw underReview();
      }

      const previous = helper.documents?.[field];
      if (previous) await deleteQuietly(previous.key);
      if (staleOther) await deleteQuietly(staleOther.key);
      return saved;
    },

    /**
     * Submit (or re-submit after rejection) the application.
     *
     * @param {string} helperId
     * @param {import('zod').infer<typeof import('@antmigo/shared').helperApplicationSchema>} body
     */
    async apply(helperId, body) {
      assertSignupOpen();
      assertIdTypeAllowed(body.idType);
      const helper = await loadHelper(helperId);
      assertEditable(helper);

      const missing = REQUIRED_DOCUMENT_KINDS.filter((kind) => !helper.documents?.[DOCUMENT_FIELDS[kind]]);
      if (missing.length) {
        throw badRequest('DOCUMENTS_MISSING', 'Please upload your selfie and ID first.', { details: { missing } });
      }
      const idDocs = [helper.documents.idFront, helper.documents.idBack].filter(Boolean);
      if (idDocs.some((doc) => doc.idType !== body.idType)) {
        throw badRequest('ID_TYPE_MISMATCH', `The ID you uploaded is not a ${ID_TYPE_COPY[body.idType].label}. Please upload it again.`);
      }
      if (body.emergencyContact.phone === helper.phone) {
        throw badRequest('VALIDATION_ERROR', 'Some fields are missing or invalid', {
          details: [{ path: 'emergencyContact.phone', message: 'Use a different number from your own' }],
        });
      }

      const now = clock.now();
      const saved = await Helper.findOneAndUpdate(
        { _id: helperId, $or: [{ verificationStatus: REJECTED }, { verificationStatus: PENDING, appliedAt: null }] },
        {
          $set: {
            name: body.name,
            email: body.email,
            address: body.address,
            emergencyContact: body.emergencyContact,
            payoutUpi: body.payoutUpi,
            idType: body.idType,
            idLast4: body.idLast4,
            declarationAcceptedAt: now,
            declarationVersion: body.declarationVersion,
            consentAcceptedAt: now,
            consentVersion: body.consentVersion,
            appliedAt: now,
            verificationStatus: PENDING,
          },
          $unset: { rejectedAt: '', rejectedBy: '', rejectionReason: '', documentsPurgedAt: '' },
        },
        { returnDocument: 'after' },
      ).lean();
      if (!saved) throw underReview();
      return saved;
    },

    /** Applications waiting for review, oldest first, or helpers in another stage. */
    async listForAdmin({ stage, page, limit }) {
      const filters = {
        under_review: { verificationStatus: PENDING, appliedAt: { $ne: null } },
        not_applied: { verificationStatus: PENDING, appliedAt: null },
        verified: { verificationStatus: VERIFIED },
        rejected: { verificationStatus: REJECTED },
      };
      const sorts = { under_review: { appliedAt: 1 }, not_applied: { createdAt: -1 }, verified: { verifiedAt: -1 }, rejected: { rejectedAt: -1 } };
      const filter = filters[stage];
      const [items, total] = await Promise.all([
        Helper.find(filter).sort({ ...sorts[stage], _id: 1 }).skip((page - 1) * limit).limit(limit).lean(),
        Helper.countDocuments(filter),
      ]);
      return { items, total };
    },

    loadHelper,

    /**
     * A short-lived link to one document, for an admin. Logged.
     *
     * @param {{ adminId: string, helperId: string, kind: string, ip?: string, userAgent?: string }} params
     */
    async issueDocumentLink({ adminId, helperId, kind, ip, userAgent }) {
      if (!DOCUMENT_FIELDS[kind]) throw notFound('DOCUMENT_KIND_UNKNOWN', 'Unknown document type');
      const helper = await loadHelper(helperId);
      const file = helper.documents?.[DOCUMENT_FIELDS[kind]];
      if (!file) throw notFound('DOCUMENT_NOT_FOUND', 'This document was not uploaded or has been deleted.');

      const link = storage.getSignedUrl(file.key, { contentType: file.contentType, context: { adminId, helperId, kind } });
      await DocumentAccessLog.create({ adminId, helperId, kind, action: 'link_issued', ip, userAgent: userAgent?.slice(0, 300) });
      return link;
    },

    /** Serve a signed link (local storage only). Logged. */
    async openDocument(token, { ip, userAgent }) {
      if (!storage.openSigned) throw notFound();
      const file = await storage.openSigned(token);
      const { adminId, helperId, kind } = file.context;
      await DocumentAccessLog.create({ adminId, helperId, kind, action: 'file_opened', ip, userAgent: userAgent?.slice(0, 300) });
      return file;
    },

    /**
     * Approve or reject an application that is under review.
     *
     * @param {{ adminId: string, helperId: string, decision: 'verified' | 'rejected', reason?: string }} params
     */
    async decide({ adminId, helperId, decision, reason }) {
      const now = clock.now();
      const update =
        decision === VERIFIED
          ? { $set: { verificationStatus: VERIFIED, verifiedBy: adminId, verifiedAt: now } }
          : { $set: { verificationStatus: REJECTED, rejectedBy: adminId, rejectedAt: now, rejectionReason: reason } };

      const helper = await Helper.findOneAndUpdate(
        { _id: helperId, verificationStatus: PENDING, appliedAt: { $ne: null } },
        update,
        { returnDocument: 'after' },
      ).lean();
      if (!helper) {
        await loadHelper(helperId); // 404 if it doesn't exist at all
        throw conflict('NOT_AWAITING_REVIEW', 'This helper has no application waiting for review.');
      }

      const name = helper.name ?? 'there';
      if (decision === VERIFIED) await notify(helper, helperVerifiedEmail({ name }), helperVerifiedPush());
      else await notify(helper, helperRejectedEmail({ name, reason }), helperRejectedPush());
      return helper;
    },

    /**
     * Delete documents of applicants rejected more than the retention period ago. Files uploaded
     * after the rejection (for a new application) are kept.
     *
     * @returns {Promise<{ helpers: number, files: number }>}
     */
    async purgeRejectedDocuments() {
      const cutoff = addSeconds(clock.now(), -config.rejectedDocsRetentionDays * DAY_SECONDS);
      const candidates = await Helper.find({
        verificationStatus: REJECTED,
        rejectedAt: { $lte: cutoff },
        documentsPurgedAt: null,
      }).lean();

      let files = 0;
      for (const helper of candidates) {
        const unset = {};
        for (const field of Object.values(DOCUMENT_FIELDS)) {
          const file = helper.documents?.[field];
          if (file && file.uploadedAt <= helper.rejectedAt) {
            await storage.delete(file.key);
            unset[`documents.${field}`] = '';
            files += 1;
          }
        }
        await Helper.updateOne(
          { _id: helper._id, verificationStatus: REJECTED, rejectedAt: helper.rejectedAt },
          { $set: { documentsPurgedAt: clock.now() }, ...(Object.keys(unset).length && { $unset: unset }) },
        );
      }
      return { helpers: candidates.length, files };
    },
  };
}

