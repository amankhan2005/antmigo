// How a helper application is shown to the helper and to admins. Never includes storage keys.
import { APPLICATION_STAGE, HELPER_VERIFICATION_STATUS } from '@antmigo/shared/constants';

export const DOCUMENT_FIELDS = Object.freeze({ selfie: 'selfie', id_front: 'idFront', id_back: 'idBack' });

export function applicationStage(helper) {
  if (helper.verificationStatus === HELPER_VERIFICATION_STATUS.VERIFIED) return APPLICATION_STAGE.VERIFIED;
  if (helper.verificationStatus === HELPER_VERIFICATION_STATUS.REJECTED) return APPLICATION_STAGE.REJECTED;
  return helper.appliedAt ? APPLICATION_STAGE.UNDER_REVIEW : APPLICATION_STAGE.NOT_APPLIED;
}

function documentSummary(helper) {
  return Object.fromEntries(
    Object.entries(DOCUMENT_FIELDS).map(([kind, field]) => {
      const file = helper.documents?.[field];
      return [
        kind,
        file
          ? { uploaded: true, contentType: file.contentType, size: file.size, uploadedAt: file.uploadedAt, idType: file.idType ?? null }
          : { uploaded: false },
      ];
    }),
  );
}

/** What the helper app sees. */
export function helperApplicationView(helper) {
  return {
    stage: applicationStage(helper),
    verificationStatus: helper.verificationStatus,
    appliedAt: helper.appliedAt ?? null,
    rejectionReason: helper.verificationStatus === HELPER_VERIFICATION_STATUS.REJECTED ? helper.rejectionReason : null,
    idType: helper.idType ?? null,
    documents: documentSummary(helper),
  };
}

/** One row of the admin verification queue. */
export function adminHelperSummary(helper) {
  return {
    id: String(helper._id),
    name: helper.name ?? null,
    phone: helper.phone,
    email: helper.email ?? null,
    stage: applicationStage(helper),
    status: helper.status,
    idType: helper.idType ?? null,
    appliedAt: helper.appliedAt ?? null,
  };
}

/** Full application for the admin's review screen. Documents are opened separately, through logged links. */
export function adminHelperDetail(helper) {
  return {
    ...adminHelperSummary(helper),
    address: helper.address ?? null,
    emergencyContact: helper.emergencyContact ?? null,
    payoutUpi: helper.payoutUpi ?? null,
    idLast4: helper.idLast4 ?? null,
    declarationAcceptedAt: helper.declarationAcceptedAt ?? null,
    declarationVersion: helper.declarationVersion ?? null,
    consentAcceptedAt: helper.consentAcceptedAt ?? null,
    consentVersion: helper.consentVersion ?? null,
    verificationStatus: helper.verificationStatus,
    verifiedBy: helper.verifiedBy ? String(helper.verifiedBy) : null,
    verifiedAt: helper.verifiedAt ?? null,
    rejectedBy: helper.rejectedBy ? String(helper.rejectedBy) : null,
    rejectedAt: helper.rejectedAt ?? null,
    rejectionReason: helper.rejectionReason ?? null,
    documentsPurgedAt: helper.documentsPurgedAt ?? null,
    documents: documentSummary(helper),
  };
}
