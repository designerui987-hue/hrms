# Runbook: Employee Invitation & Activation

1. Sign in as `TENANT_ADMIN` or `HR_ADMIN`.
2. Open **People -> Live Employee Directory -> Add Employee**.
3. Enter employee details, select **Create & Send VetanOS Login Invitation**, and choose an authorized role (`TENANT_ADMIN` is restricted to `TENANT_ADMIN`/`TENANT_OWNER`; `SUPER_ADMIN` is never selectable).
4. `inviteEmployee` creates the `public.invitations` record (7-day expiry) and dispatches a Supabase Auth email via `inviteUserByEmail` with an allow-listed redirect URL.
5. If email delivery fails, the invitation is marked `FAILED` and can be retried via **Resend Invitation** (`resendEmployeeInvitation`), or cancelled via **Revoke Invitation** (`revokeEmployeeInvitation`).
6. The employee opens the verification link, sets their own `>= 12`-character password in `SetPasswordView`, and `completeEmployeeActivation` atomically activates `public.users` and links `employees.user_uid`.
