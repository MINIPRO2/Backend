import crypto from 'crypto';
import { initFirebase } from '../config/firebase';
import {
  UserRepository,
  UserProfileRecord,
  AccountDeletionSummary,
  UsernameConflictError,
  EmailConflictError,
  UserNotFoundError,
  hashPassword,
  verifyPassword,
} from '../repositories/user.repository';

export class ValidationError extends Error {
  public readonly field?: string;
  public readonly fields?: Record<string, string>;
  constructor(
    message: string,
    field?: string,
    fields?: Record<string, string>
  ) {
    super(message);
    this.name = 'ValidationError';
    this.field = field;
    this.fields = fields;
  }
}

export class InvalidCredentialsError extends Error {
  constructor(message = 'Correo o contraseña incorrectos') {
    super(message);
    this.name = 'InvalidCredentialsError';
  }
}

export class ReauthenticationRequiredError extends Error {
  public readonly code = 'auth/requires-recent-login';
  constructor(
    message = 'Por seguridad, cierra sesión y vuelve a ingresar antes de eliminar tu cuenta.'
  ) {
    super(message);
    this.name = 'ReauthenticationRequiredError';
  }
}

const USERNAME_REGEX = /^[a-zA-Z0-9._-]{3,20}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NAME_MIN_LENGTH = 2;
const NAME_MAX_LENGTH = 60;
const EMAIL_MAX_LENGTH = 254;
const AVATAR_MAX_LENGTH = 500;

/**
 * Capa de Lógica de Negocio (Service) - TS-01:
 * Valida formatos y campos obligatorios con mensajes claros para el estudiante
 * y coordina la persistencia de perfiles y unicidad de username en Firestore.
 */
export class UserService {
  private readonly repository: UserRepository;

  constructor(repository = new UserRepository()) {
    this.repository = repository;
  }

  validateUsernameFormat(rawUsername: unknown): {
    username: string;
    usernameLower: string;
  } {
    const username =
      typeof rawUsername === 'string' ? rawUsername.trim() : '';

    if (!username) {
      throw new ValidationError(
        'Escribe un nombre de usuario para identificarte en las salas.',
        'username'
      );
    }

    if (username.length < 3 || username.length > 20) {
      throw new ValidationError(
        'El nombre de usuario debe tener entre 3 y 20 caracteres.',
        'username'
      );
    }

    if (!USERNAME_REGEX.test(username)) {
      throw new ValidationError(
        'Usa solo letras, números, puntos (.), guiones (-) o guiones bajos (_), sin espacios.',
        'username'
      );
    }

    return {
      username,
      usernameLower: username.toLowerCase(),
    };
  }

  validatePasswordStrength(rawPassword: unknown): string {
    const password = typeof rawPassword === 'string' ? rawPassword : '';
    if (!password) {
      throw new ValidationError(
        'Escribe una contraseña para proteger tu cuenta.',
        'password'
      );
    }
    if (password.length < 8) {
      throw new ValidationError(
        'La contraseña es muy corta: debe tener al menos 8 caracteres, incluyendo letras y números.',
        'password'
      );
    }
    if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) {
      throw new ValidationError(
        'La contraseña es débil: combina letras y al menos un número para mayor seguridad.',
        'password'
      );
    }
    return password;
  }

  async checkUsernameAvailability(
    rawUsername: unknown,
    excludeUid?: string
  ): Promise<{ available: boolean; username: string; message: string }> {
    const { username, usernameLower } =
      this.validateUsernameFormat(rawUsername);
    const available = await this.repository.isUsernameAvailable(
      usernameLower,
      excludeUid
    );

    return {
      available,
      username,
      message: available
        ? 'El nombre de usuario está disponible.'
        : 'Este nombre de usuario ya está ocupado. Elige otro diferente.',
    };
  }

  async getMyProfile(uid: string): Promise<UserProfileRecord | null> {
    return this.repository.findByUid(uid);
  }

  async registerManualUser(params: {
    uid: string;
    emailFromToken: string;
    body: Record<string, unknown>;
  }): Promise<UserProfileRecord> {
    const firstName = String(
      params.body.firstName ?? params.body.nombres ?? ''
    ).trim();
    const lastName = String(
      params.body.lastName ?? params.body.apellidos ?? ''
    ).trim();
    const email = String(
      params.body.email ?? params.body.correo ?? params.emailFromToken ?? ''
    )
      .trim()
      .toLowerCase();
    const avatar = String(
      params.body.avatar ?? params.body.avatarUrl ?? ''
    ).trim();
    const rawPassword = params.body.password;

    if (!firstName) {
      throw new ValidationError(
        'Por favor ingresa tus nombres.',
        'firstName'
      );
    }

    if (!lastName) {
      throw new ValidationError(
        'Por favor ingresa tus apellidos.',
        'lastName'
      );
    }

    const { username, usernameLower } = this.validateUsernameFormat(
      params.body.username
    );

    if (!email || !EMAIL_REGEX.test(email)) {
      throw new ValidationError(
        'Escribe un correo válido (ejemplo: ejemplo@correo.com).',
        'email'
      );
    }

    let passwordHash: string | undefined;
    if (typeof rawPassword === 'string' && rawPassword.length > 0) {
      const validPassword = this.validatePasswordStrength(rawPassword);
      passwordHash = hashPassword(validPassword);
    }

    const resolvedAvatar =
      avatar ||
      `${firstName.charAt(0)}${lastName.charAt(0)}`.toUpperCase() ||
      'SR';

    return this.repository.registerManualProfile({
      uid: params.uid,
      firstName,
      lastName,
      username,
      usernameLower,
      email,
      avatar: resolvedAvatar,
      passwordHash,
    });
  }

  async registerManualViaBackendAuth(
    body: Record<string, unknown>
  ): Promise<UserProfileRecord> {
    const firstName = String(body.firstName ?? body.nombres ?? '').trim();
    const lastName = String(body.lastName ?? body.apellidos ?? '').trim();
    const email = String(body.email ?? body.correo ?? '')
      .trim()
      .toLowerCase();
    const avatar = String(body.avatar ?? body.avatarUrl ?? '').trim();

    if (!firstName) {
      throw new ValidationError(
        'Por favor ingresa tus nombres.',
        'firstName'
      );
    }

    if (!lastName) {
      throw new ValidationError(
        'Por favor ingresa tus apellidos.',
        'lastName'
      );
    }

    const { username, usernameLower } = this.validateUsernameFormat(
      body.username
    );

    if (!email || !EMAIL_REGEX.test(email)) {
      throw new ValidationError(
        'Escribe un correo válido (ejemplo: ejemplo@correo.com).',
        'email'
      );
    }

    const validPassword = this.validatePasswordStrength(body.password);

    // Verifica primero que el username esté libre antes de crear el usuario en Firebase Auth
    const isUsernameFree =
      await this.repository.isUsernameAvailable(usernameLower);
    if (!isUsernameFree) {
      throw new UsernameConflictError();
    }

    const existingEmail =
      await this.repository.findByEmailWithCredentials(email);
    if (existingEmail) {
      throw new EmailConflictError();
    }

    let uid = `usr_${crypto.randomBytes(10).toString('hex')}`;
    const { auth } = initFirebase();

    if (auth) {
      try {
        const fbUser = await auth.createUser({
          email,
          password: validPassword,
          displayName: `${firstName} ${lastName}`.trim(),
        });
        uid = fbUser.uid;
      } catch (err: unknown) {
        const code = (err as { code?: string })?.code || '';
        if (code === 'auth/email-already-exists') {
          throw new EmailConflictError();
        }
      }
    }

    const resolvedAvatar =
      avatar ||
      `${firstName.charAt(0)}${lastName.charAt(0)}`.toUpperCase() ||
      'SR';

    return this.repository.registerManualProfile({
      uid,
      firstName,
      lastName,
      username,
      usernameLower,
      email,
      avatar: resolvedAvatar,
      passwordHash: hashPassword(validPassword),
    });
  }

  async loginManualViaBackendAuth(
    body: Record<string, unknown>
  ): Promise<UserProfileRecord> {
    const email = String(body.email ?? body.correo ?? '')
      .trim()
      .toLowerCase();
    const password = String(body.password ?? '');

    if (!email || !EMAIL_REGEX.test(email)) {
      throw new ValidationError(
        'Escribe un correo válido (ejemplo: ejemplo@correo.com).',
        'email'
      );
    }

    if (!password) {
      throw new ValidationError('Ingresa tu contraseña.', 'password');
    }

    const found = await this.repository.findByEmailWithCredentials(email);
    if (!found || !found.passwordHash) {
      throw new InvalidCredentialsError('Correo o contraseña incorrectos');
    }

    if (!verifyPassword(password, found.passwordHash)) {
      throw new InvalidCredentialsError('Correo o contraseña incorrectos');
    }

    return found.profile;
  }

  async syncGoogleUser(params: {
    uid: string;
    emailFromToken: string;
    nameFromToken?: string;
    pictureFromToken?: string;
    body?: Record<string, unknown>;
  }): Promise<UserProfileRecord> {
    const rawName = String(
      params.body?.displayName ?? params.nameFromToken ?? ''
    ).trim();
    const parts = rawName ? rawName.split(/\s+/) : [];
    const defaultFirstName = parts[0] || 'Estudiante';
    const defaultLastName = parts.slice(1).join(' ');

    const firstName =
      String(params.body?.firstName ?? '').trim() || defaultFirstName;
    const lastName =
      String(params.body?.lastName ?? '').trim() || defaultLastName;
    const email = (
      String(params.body?.email ?? '').trim() || params.emailFromToken
    ).toLowerCase();
    const avatar =
      String(params.body?.avatar ?? params.pictureFromToken ?? '').trim() ||
      `${firstName.charAt(0)}${lastName.charAt(0) || 'G'}`.toUpperCase();

    return this.repository.syncGoogleProfile({
      uid: params.uid,
      email,
      firstName,
      lastName,
      avatar,
    });
  }

  async setUsername(params: {
    uid: string;
    emailFromToken: string;
    nameFromToken?: string;
    pictureFromToken?: string;
    rawUsername: unknown;
    avatar?: unknown;
  }): Promise<UserProfileRecord> {
    const { username, usernameLower } = this.validateUsernameFormat(
      params.rawUsername
    );

    const rawName = (params.nameFromToken || '').trim();
    const parts = rawName ? rawName.split(/\s+/) : [];
    const firstName = parts[0] || undefined;
    const lastName = parts.length > 1 ? parts.slice(1).join(' ') : undefined;
    const customAvatar =
      typeof params.avatar === 'string' && params.avatar.trim()
        ? params.avatar.trim()
        : params.pictureFromToken;

    return this.repository.assignUniqueUsername({
      uid: params.uid,
      username,
      usernameLower,
      email: params.emailFromToken,
      firstName,
      lastName,
      avatar: customAvatar,
    });
  }

  private validateProfileAvatar(rawAvatar: unknown): {
    value: string;
    error?: string;
  } {
    const avatar = typeof rawAvatar === 'string' ? rawAvatar.trim() : '';
    if (!avatar) {
      return { value: '' };
    }
    if (avatar.length > AVATAR_MAX_LENGTH) {
      return {
        value: avatar,
        error: `El avatar no puede superar los ${AVATAR_MAX_LENGTH} caracteres.`,
      };
    }
    if (
      /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(avatar) ||
      avatar.includes('://')
    ) {
      try {
        const parsed = new URL(avatar);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          return {
            value: avatar,
            error:
              'Ingresa una URL de imagen válida que comience con https:// o http://.',
          };
        }
      } catch {
        return {
          value: avatar,
          error:
            'Ingresa una URL de imagen válida que comience con https:// o http://.',
        };
      }
    }
    return { value: avatar };
  }

  async updateProfile(params: {
    uid: string;
    emailFromToken: string;
    body: Record<string, unknown>;
    partial?: boolean;
    requireEmail?: boolean;
  }): Promise<UserProfileRecord> {
    const existingProfile = await this.repository.findByUid(params.uid);
    if (!existingProfile) {
      throw new UserNotFoundError();
    }

    const isPartial = Boolean(params.partial);
    const hasFirstName =
      params.body.firstName !== undefined || params.body.nombres !== undefined;
    const hasLastName =
      params.body.lastName !== undefined || params.body.apellidos !== undefined;
    const hasUsername = params.body.username !== undefined;
    const hasEmail =
      params.body.email !== undefined || params.body.correo !== undefined;
    const hasAvatar =
      params.body.avatar !== undefined || params.body.avatarUrl !== undefined;

    const rawFirstName =
      hasFirstName || !isPartial
        ? params.body.firstName ?? params.body.nombres ?? ''
        : existingProfile.firstName;
    const rawLastName =
      hasLastName || !isPartial
        ? params.body.lastName ?? params.body.apellidos ?? ''
        : existingProfile.lastName;
    const rawUsername =
      hasUsername || !isPartial
        ? params.body.username
        : existingProfile.username;
    const rawEmail =
      hasEmail || (!isPartial && params.requireEmail)
        ? params.body.email ?? params.body.correo ?? ''
        : existingProfile.email || params.emailFromToken;
    const rawAvatar =
      hasAvatar
        ? params.body.avatar ?? params.body.avatarUrl ?? ''
        : existingProfile.avatar;

    const firstName =
      typeof rawFirstName === 'string' ? rawFirstName.trim() : '';
    const lastName = typeof rawLastName === 'string' ? rawLastName.trim() : '';
    const normalizedEmail =
      typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : '';

    const fieldErrors: Record<string, string> = {};

    if (!firstName) {
      fieldErrors.firstName = 'Por favor ingresa tus nombres.';
    } else if (
      firstName.length < NAME_MIN_LENGTH ||
      firstName.length > NAME_MAX_LENGTH
    ) {
      fieldErrors.firstName = `Tus nombres deben tener entre ${NAME_MIN_LENGTH} y ${NAME_MAX_LENGTH} caracteres.`;
    }

    if (!lastName) {
      fieldErrors.lastName = 'Por favor ingresa tus apellidos.';
    } else if (
      lastName.length < NAME_MIN_LENGTH ||
      lastName.length > NAME_MAX_LENGTH
    ) {
      fieldErrors.lastName = `Tus apellidos deben tener entre ${NAME_MIN_LENGTH} y ${NAME_MAX_LENGTH} caracteres.`;
    }

    let username = '';
    let usernameLower = '';
    try {
      const validatedUsername = this.validateUsernameFormat(rawUsername);
      username = validatedUsername.username;
      usernameLower = validatedUsername.usernameLower;
    } catch (err) {
      if (err instanceof ValidationError) {
        fieldErrors.username = err.message;
      } else {
        throw err;
      }
    }

    if (!normalizedEmail) {
      fieldErrors.email = 'Por favor ingresa tu correo electrónico.';
    } else if (
      normalizedEmail.length > EMAIL_MAX_LENGTH ||
      !EMAIL_REGEX.test(normalizedEmail)
    ) {
      fieldErrors.email =
        'Escribe un correo válido (ejemplo: ejemplo@correo.com).';
    }

    const validatedAvatar = this.validateProfileAvatar(rawAvatar);
    if (validatedAvatar.error) {
      fieldErrors.avatar = validatedAvatar.error;
    }

    const errorEntries = Object.entries(fieldErrors);
    if (errorEntries.length > 0) {
      const [firstField, firstMessage] = errorEntries[0];
      throw new ValidationError(firstMessage, firstField, fieldErrors);
    }

    const resolvedAvatar =
      validatedAvatar.value ||
      `${firstName.charAt(0)}${lastName.charAt(0)}`.toUpperCase() ||
      'SR';

    const emailChanged =
      normalizedEmail !== (existingProfile.email || '').trim().toLowerCase();
    const usernameChanged =
      usernameLower !== (existingProfile.usernameLower || '').toLowerCase();

    if (usernameChanged) {
      const isUsernameFree = await this.repository.isUsernameAvailable(
        usernameLower,
        params.uid
      );
      if (!isUsernameFree) {
        throw new UsernameConflictError(
          'Este nombre de usuario ya está ocupado. Elige otro diferente.'
        );
      }
    }

    const { auth } = initFirebase();

    if (emailChanged) {
      const isEmailFreeInDb = await this.repository.isEmailAvailable(
        normalizedEmail,
        params.uid
      );
      if (!isEmailFreeInDb) {
        throw new EmailConflictError(
          'Este correo ya está registrado por otro usuario. Usa un correo diferente.'
        );
      }

      if (auth) {
        try {
          const authUserByEmail = await auth.getUserByEmail(normalizedEmail);
          if (authUserByEmail && authUserByEmail.uid !== params.uid) {
            throw new EmailConflictError(
              'Este correo ya está registrado por otro usuario. Usa un correo diferente.'
            );
          }
        } catch (err: unknown) {
          if (err instanceof EmailConflictError) {
            throw err;
          }
          const code = (err as { code?: string })?.code || '';
          if (code !== 'auth/user-not-found') {
            throw err;
          }
        }
      }
    }

    const nextDisplayName = `${firstName} ${lastName}`.trim();
    const prevDisplayName =
      `${existingProfile.firstName} ${existingProfile.lastName}`.trim();
    const displayNameChanged = nextDisplayName !== prevDisplayName;

    let authEmailUpdated = false;
    let authDisplayNameUpdated = false;

    if (auth && (emailChanged || displayNameChanged)) {
      const updatePayload: { email?: string; displayName?: string } = {};
      if (emailChanged) {
        updatePayload.email = normalizedEmail;
      }
      if (displayNameChanged) {
        updatePayload.displayName = nextDisplayName;
      }

      try {
        await auth.updateUser(params.uid, updatePayload);
        authEmailUpdated = emailChanged;
        authDisplayNameUpdated = displayNameChanged;
      } catch (err: unknown) {
        const code = (err as { code?: string })?.code || '';
        if (code === 'auth/email-already-exists') {
          throw new EmailConflictError(
            'Este correo ya está registrado por otro usuario. Usa un correo diferente.'
          );
        }
        if (code === 'auth/invalid-email') {
          throw new ValidationError(
            'Escribe un correo válido (ejemplo: ejemplo@correo.com).',
            'email',
            { email: 'Escribe un correo válido (ejemplo: ejemplo@correo.com).' }
          );
        }
        if (code !== 'auth/user-not-found') {
          throw err;
        }
      }
    }

    try {
      return await this.repository.updateProfile({
        uid: params.uid,
        firstName,
        lastName,
        avatar: resolvedAvatar,
        username,
        usernameLower,
        email: normalizedEmail,
      });
    } catch (firestoreErr) {
      if (auth && (authEmailUpdated || authDisplayNameUpdated)) {
        const rollbackPayload: { email?: string; displayName?: string } = {};
        if (authEmailUpdated && existingProfile.email) {
          rollbackPayload.email = existingProfile.email;
        }
        if (authDisplayNameUpdated) {
          rollbackPayload.displayName = prevDisplayName;
        }
        await auth.updateUser(params.uid, rollbackPayload).catch(() => {});
      }
      throw firestoreErr;
    }
  }

  async deleteMyAccount(uid: string): Promise<AccountDeletionSummary> {
    const { db, auth, error } = initFirebase();
    if (!db || !auth || error) {
      throw new Error(
        error ||
          'No fue posible conectar con los servicios de autenticación y base de datos.'
      );
    }

    // Paso 1 y 2: Liberar username, limpiar salas/mensajes asociados y borrar users/{uid} en Firestore
    const summary = await this.repository.deleteAccountCascade(uid);

    // Paso 3: Eliminar definitivamente el usuario en Firebase Authentication
    try {
      await auth.deleteUser(uid);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/requires-recent-login') {
        throw new ReauthenticationRequiredError();
      }
      if (code !== 'auth/user-not-found') {
        throw err;
      }
    }

    return summary;
  }
}

export { UsernameConflictError, EmailConflictError, UserNotFoundError };
