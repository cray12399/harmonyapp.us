# Finish native passkey setup

The API and mobile app use `harmonyapp.us` as the relying party ID. Password
login remains available until native association is configured. The server
returns `iosReady` and `androidReady` from `GET /api/auth/passkeys/config`;
the mobile app shows passkey controls only for a configured platform.

1. Register the iOS bundle ID `com.jankesmernteam.mobile` with the Apple
   Developer account and obtain the ten-character Apple Team ID.
2. Obtain the SHA-256 fingerprint of each Android signing certificate used
   for this app. Development and release builds can use different certificates.
3. Add the following lines to the droplet's private
   `/home/mern/harmonyapp.us/server/.env` (do not commit them):

   ```dotenv
   PASSKEY_APPLE_TEAM_ID=YOUR_APPLE_TEAM_ID
   PASSKEY_ANDROID_SHA256_FINGERPRINTS=AA:BB:...:FF
   ```

4. Add the exact-match location in `server/deploy/passkeys-nginx.conf` to the
   HTTPS `server_name harmonyapp.us` block in
   `/etc/nginx/sites-available/harmonyapp.us`, then run `sudo nginx -t` and
   `sudo systemctl reload nginx`. This ensures Apple's extensionless
   association file has the JSON content type.
5. Re-run the `Sync main to droplet` GitHub Actions workflow. It copies the
   private env, restarts the API, builds the web assets, and generates both
   association files under `web/dist/.well-known/`.
6. Confirm both URLs return HTTP 200 with `Content-Type: application/json`:
   `https://harmonyapp.us/.well-known/apple-app-site-association` and
   `https://harmonyapp.us/.well-known/assetlinks.json`. Verify their app IDs
   and fingerprints before installing a new native development or release
   build. Passkeys cannot work in Expo Go because it lacks the native module.

The generated files contain only public app identifiers and fingerprints.
The API accepts Android assertions only from the configured signing
certificate origins. The iOS app uses the associated HTTPS origin.
