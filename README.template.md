# S3-only Public VIF Prefix Lists

This repository contains BGP prefix lists for filtering S3 traffic over AWS Direct Connect Public VIF.

## Why?

To use S3 with Direct Connect, customers often use a Public VIF. By filtering to only S3 prefixes for specific regions, you can limit the scope of routes received from AWS (AS16509). This allows you to route only S3 traffic over the Direct Connect connection while sending all other AWS traffic (EC2, etc.) over the Internet, reducing Direct Connect data transfer costs and bandwidth usage.

## Architecture

```
┌─────────────────┐                                    ┌─────────────────┐
│                 │                                    │                 │
│  Customer       │                                    │      AWS        │
│  Network        │                                    │                 │
│  ┌──────────┐   │                                    │   ┌──────────┐  │
│  │  Router  │   │    Direct Connect Public VIF       │   │    S3    │  │
│  │  (with   │───┼───────────────────────────────────>│   │ (Region) │  │
│  │ filters) │   │    ✓ S3 prefixes only (filtered)   │   └──────────┘  │
│  └────┬─────┘   │                                    │                 │
│       │         │                                    │   ┌──────────┐  │
│       │         │         Internet                   │   │   EC2    │  │
│       └─────────┼───────────────────────────────────>│   │  Other   │  │
│                 │    ✓ All other AWS traffic         │   │ Services │  │
│                 │                                    │   └──────────┘  │
└─────────────────┘                                    └─────────────────┘
```

With BGP prefix filtering in place:
- Traffic to S3 in the specified region → Direct Connect Public VIF
- All other AWS traffic (EC2, other services) → Internet

**Important:** These prefix filters only control outbound traffic from your network to AWS. Return traffic from AWS to your network will use whichever path AWS chooses based on the prefixes you announce via BGP.

## Configuration Files

Last updated: {{TIMESTAMP}}

| Region | Country | Region Name | Cisco IOS | Juniper |
| --- | --- | --- | --- | --- |
{{REGION_TABLE}}

## Usage

### Cisco IOS

```
ip prefix-list aws-s3-<region> seq <N> permit <prefix> le 24
ipv6 prefix-list aws-s3-<region> seq <N> permit <prefix> le 48
```

For more information on configuring prefix lists in Cisco IOS, see:
- [BGP Prefix Filtering - Noction](https://www.noction.com/knowledge-base/bgp-prefix-filtering)

### Juniper

```
policy-options {
    prefix-list aws-s3-<region> {
        <prefix> orlonger;
    }
}
```

For more information on configuring prefix lists in Juniper, see:
- [Juniper: Example: Configuring a Prefix List](https://www.juniper.net/documentation/us/en/software/junos/routing-policy/topics/example/policy-prefix-list.html)

## Automation

This repository is automatically updated via GitHub Actions when AWS publishes changes to ip-ranges.json.

### Setting up the Lambda Webhook

To automatically trigger updates when AWS publishes a new ip-ranges.json file:

1. Subscribe an AWS Lambda function to the SNS topic `arn:aws:sns:us-east-1:806199016981:AmazonIpSpaceChanged`

2. Use the Lambda function code from `lambda-webhook-trigger.js` in this repository

3. Configure the following environment variables in your Lambda function:
   - `GITHUB_OWNER` - Your GitHub username (e.g., `chriselsen`)
   - `GITHUB_TOKEN` - GitHub Personal Access Token with `repo` scope
   - `GITHUB_REPOS` - Comma-separated list of repositories (e.g., `s3-only-pubvif,AWS-Geofeed`)

4. Create a GitHub Personal Access Token:
   - Go to GitHub Settings → Developer settings → Personal access tokens → Fine-grained tokens
   - Select only the repositories listed in `GITHUB_REPOS` and grant the repository permission **Contents: Read and write**, which is what the `repository_dispatch` API requires
   - Set an expiry date and store the token securely (for example in AWS Secrets Manager instead of a plain Lambda environment variable)
5. Give the function its own execution role that is only allowed to write to its own CloudWatch Logs log group, and set a retention period on that log group.

The function sends one `repository_dispatch` event per repository and expects HTTP status 204 from GitHub. If any repository does not return 204 (for example because the token has expired or was revoked) or the request fails or times out after 15 seconds, the function raises an error after all repositories were contacted. The invocation then counts in the Lambda `Errors` metric, so a CloudWatch alarm on that metric will notify you. Lambda retries failed asynchronous invocations, which can trigger a repository that already succeeded a second time; the workflows are safe to run repeatedly.

### Testing the Webhook

To manually trigger the workflow for testing:

```bash
curl -X POST \
  -H "Accept: application/vnd.github+json" \
  -H "Authorization: Bearer YOUR_GITHUB_TOKEN" \
  -H "X-GitHub-Api-Version: 2022-11-28" \
  https://api.github.com/repos/OWNER/s3-only-pubvif/dispatches \
  -d '{"event_type":"webhook"}'
```

Or use the GitHub UI:
- Go to the **Actions** tab in your repository
- Select the **generate-s3-prefix-lists** workflow
- Click **Run workflow** → **Run workflow**

Check the Actions tab to see the workflow run and verify it completes successfully.

### Tracking Updates

To receive notifications when S3 prefix lists are updated:

1. **Watch this repository**: Click "Watch" → "All Activity" at the top of the page
2. **Subscribe to releases**: Click "Watch" → "Custom" → Check "Releases" (a release is created for each update)
3. **RSS feed**: Subscribe to the commits feed: `https://github.com/OWNER/s3-only-pubvif/commits/main.atom`

## Notes

- Excludes China regions (cn-north-1, cn-northwest-1)
- IPv4 prefixes use 'le 24' to match more specific BGP announcements
- IPv6 prefixes use 'le 48' to match more specific BGP announcements
- Config files are only updated when actual IP ranges change

## Additional Considerations

While the prefix filters above reduce the number of routes received from AWS, you should also consider limiting the prefixes announced from your network to AWS.

Currently, AWS does not support filtering return traffic to only S3. Any prefixes you announce via the Direct Connect Public VIF will be reachable from all AWS services, not just S3. This means that even if you only accept S3 routes from AWS, traffic from EC2 and other services can still reach your network via Direct Connect.

**Recommended approach:** Announce only a /32 IPv4 prefix (single IP address) to AWS and use NAT/PAT (Port Address Translation) on your router to access S3. This minimizes your exposure while still allowing S3 traffic over Direct Connect.
