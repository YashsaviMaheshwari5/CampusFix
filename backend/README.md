# CampusFix backend

## Bootstrap the first local development administrator

The bootstrap script is an explicit, one-time command. It runs only when `NODE_ENV=development` and `MONGODB_URI` points to `localhost` or `127.0.0.1` with database `campusfix`. It refuses to run if an administrator already exists or if `ADMIN_EMAIL` belongs to any account. It never promotes an existing account. The password is hashed with the same bcrypt helper used by normal authentication.

In PowerShell, configure the environment in the current terminal and run the seed from the backend folder:

```powershell
Set-Location C:\Users\ASUS\CampusFix\backend
$env:NODE_ENV = 'development'
$env:MONGODB_URI = 'mongodb://127.0.0.1:27017/campusfix'
$env:ADMIN_NAME = Read-Host 'Administrator full name'
$env:ADMIN_EMAIL = Read-Host 'Administrator email'
$adminPasswordSecure = Read-Host 'Administrator password' -AsSecureString
$adminPasswordPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($adminPasswordSecure)
try {
  $env:ADMIN_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($adminPasswordPointer)
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($adminPasswordPointer)
}
npm run seed:admin
Remove-Item Env:ADMIN_PASSWORD
Remove-Item Env:ADMIN_NAME
Remove-Item Env:ADMIN_EMAIL
```

The seed prints only a generic success message; it does not print the email, password, hash, or MongoDB URI. If it reports that the email is already in use, it leaves that account unchanged. If an administrator already exists, the script refuses to create another one.

To verify the new account in MongoDB Compass, connect to `mongodb://127.0.0.1:27017`, open `campusfix` → `users`, and filter with:

```json
{ "email": "the-admin-email-you-entered", "role": "admin" }
```

Confirm the returned document has `role: "admin"` and `active: true`. The document stores a password hash; the plaintext password is never stored.
