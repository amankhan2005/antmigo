// Finds and creates customer, helper and admin accounts. A phone number may have both a customer
// and a helper account; the app's role decides which one a login uses.
import { ROLES } from '@antmigo/shared/constants';
import { conflict, forbidden } from '../../lib/errors.js';
import { Admin } from '../../models/Admin.js';
import { Customer } from '../../models/Customer.js';
import { Helper } from '../../models/Helper.js';

const APP_MODELS = { [ROLES.CUSTOMER]: Customer, [ROLES.HELPER]: Helper };
const MODELS = { ...APP_MODELS, [ROLES.ADMIN]: Admin };

const modelFor = (role, models = MODELS) => {
  const Model = models[role];
  if (!Model) throw new Error(`No account model for role ${role}`);
  return Model;
};

/**
 * @param {{ clock: import('../../lib/clock.js').Clock }} deps
 */
export function createAccountService({ clock }) {
  return {
    /**
     * After a verified OTP: load the account for this phone, creating it on first login.
     * With allowCreate false (helper sign-up closed), only existing accounts sign in.
     */
    async findOrCreateByPhone(role, phone, { allowCreate = true } = {}) {
      const Model = modelFor(role, APP_MODELS);
      if (!allowCreate) {
        const existing = await Model.findOneAndUpdate({ phone }, { $set: { phoneVerified: true } }, { returnDocument: 'after' }).lean();
        if (!existing) throw forbidden('HELPER_SIGNUP_CLOSED', 'Helper sign-up is not open yet.');
        return existing;
      }
      const query = Model.findOneAndUpdate(
        { phone },
        { $set: { phoneVerified: true } },
        { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
      );
      try {
        return await query.lean();
      } catch (err) {
        if (err.code !== 11000) throw err; // two first logins at once: the other one created it
        return Model.findOneAndUpdate({ phone }, { $set: { phoneVerified: true } }, { returnDocument: 'after' }).lean();
      }
    },

    async findByGoogleId(role, googleId) {
      return modelFor(role, APP_MODELS).findOne({ googleId }).lean();
    },

    async findById(role, id) {
      return modelFor(role).findById(id).lean();
    },

    /**
     * Attach a Google identity to an account whose phone was just verified.
     *
     * @param {string} role
     * @param {object} account
     * @param {{ sub: string, email?: string, name?: string }} identity
     */
    async linkGoogle(role, account, identity) {
      if (account.googleId === identity.sub) return account;
      if (account.googleId) {
        throw conflict('PHONE_LINKED_TO_OTHER_GOOGLE', 'This phone number is already linked to a different Google account.');
      }
      const Model = modelFor(role, APP_MODELS);
      const set = { googleId: identity.sub };
      if (!account.email && identity.email) set.email = identity.email;
      if (!account.name && identity.name) set.name = identity.name;
      try {
        const updated = await Model.findOneAndUpdate(
          { _id: account._id, googleId: { $in: [null] } },
          { $set: set },
          { returnDocument: 'after' },
        ).lean();
        if (!updated) {
          throw conflict('PHONE_LINKED_TO_OTHER_GOOGLE', 'This phone number is already linked to a different Google account.');
        }
        return updated;
      } catch (err) {
        if (err.code === 11000) {
          throw conflict('GOOGLE_LINKED_TO_OTHER_PHONE', 'This Google account is already linked to a different phone number.');
        }
        throw err;
      }
    },

    /**
     * Admin Google sign-in: only verified emails listed in the admins collection.
     *
     * @param {{ sub: string, email?: string, emailVerified: boolean, name?: string }} identity
     */
    async adminSignIn(identity) {
      const denied = () => forbidden('NOT_AN_ADMIN', 'This Google account does not have admin access.');
      if (!identity.email || !identity.emailVerified) throw denied();

      const admin = await Admin.findOne({ email: identity.email, active: true }).lean();
      if (!admin) throw denied();
      if (admin.googleId && admin.googleId !== identity.sub) throw denied();

      return Admin.findOneAndUpdate(
        { _id: admin._id },
        { $set: { googleId: identity.sub, lastLoginAt: clock.now(), ...(!admin.name && identity.name && { name: identity.name }) } },
        { returnDocument: 'after' },
      ).lean();
    },

    /** True if the account still exists and may hold a session. */
    isUsable(role, account) {
      if (!account) return false;
      if (role === ROLES.ADMIN) return account.active === true;
      return account.phoneVerified === true;
    },

    /** The account as the apps see it. Never includes Google IDs or internal fields. */
    toPublic(role, account) {
      const base = { id: String(account._id), role, name: account.name ?? null, email: account.email ?? null };
      if (role === ROLES.ADMIN) return { ...base, adminRole: account.role };
      const user = { ...base, phone: account.phone, googleLinked: Boolean(account.googleId) };
      if (role === ROLES.HELPER) {
        user.verificationStatus = account.verificationStatus;
        user.status = account.status;
      }
      return user;
    },
  };
}
