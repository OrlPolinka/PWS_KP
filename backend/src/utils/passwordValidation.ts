export const PASSWORD_REQUIREMENTS_MESSAGE =
  'Пароль должен содержать не менее 8 символов, включая букву, цифру и спецсимвол.';

export function validatePassword(password: string): void {
  if (
    password.length < 8 ||
    !/[\p{L}]/u.test(password) ||
    !/\p{N}/u.test(password) ||
    !/[^\p{L}\p{N}\s]/u.test(password)
  ) {
    throw new Error(PASSWORD_REQUIREMENTS_MESSAGE);
  }
}
