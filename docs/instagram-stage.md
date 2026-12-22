# Private temporary video staging

Use a dedicated private Cloudflare R2 bucket with a one-day expiration lifecycle rule covering every Pacifica object under the instagram/ prefix. Keep separate prefixes and lifecycles for any legacy clients. Confirm the rule is active before enabling uploads. Cloudflare may remove objects asynchronously after the threshold. Disable public bucket access. Store a bucket-scoped Object Read & Write API token's S3 credentials in Pacifica's server secret store.

- PACIFICA_INSTAGRAM_R2_ACCOUNT_ID
- PACIFICA_INSTAGRAM_R2_BUCKET
- PACIFICA_INSTAGRAM_R2_ACCESS_KEY_ID
- PACIFICA_INSTAGRAM_R2_SECRET_ACCESS_KEY

Allow PUT through [bucket CORS](https://developers.cloudflare.com/r2/buckets/cors/) only from the exact authorized Pacifica application origins. Allow Content-Type and x-amz-content-sha256. Keep preview credentials and storage separate from production. Use the default R2 S3 endpoint for this implementation.

The application generates private opaque object keys per member and approved edit. A [presigned PUT](https://developers.cloudflare.com/r2/api/s3/presigned-urls/) expires in ten minutes. Send video/mp4 and the lowercase SHA-256 digest in the signed headers. The presigned query uses the S3 UNSIGNED-PAYLOAD marker and signs the exact x-amz-content-sha256 header. The server checks length, type and a streamed digest before issuing a one-hour read capability for Instagram. Keep signed URLs out of logs, persisted reports and client analytics. Uploaded objects are subject to the [configured lifecycle](https://developers.cloudflare.com/r2/buckets/object-lifecycles/).

Run `node --import tsx --test tests/review/instagram-stage.test.mjs` for local contract checks. To verify a deployment, use a small owned MP4 on preview. Check a successful PUT, rejection of altered headers, signed server read, anonymous read denial and eventual expiration. No posting is necessary. To disable staging remove the dedicated credentials and revoke the token. Retain the expiration rule until the bucket is empty.
