const https = require('https');

const doPostRequest = (repo) => {
  const data = JSON.stringify({ event_type: 'webhook' });
  return new Promise((resolve, reject) => {
    const options = {
      host: 'api.github.com',
      path: `/repos/${process.env.GITHUB_OWNER}/${repo}/dispatches`,
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${process.env.GITHUB_TOKEN}`,
        'Accept': 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'AWS Lambda',
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(data)
      }
    };
    const req = https.request(options, (res) => {
      let body = '';
      res.on('data', (chunk) => { if (body.length < 500) body += chunk; });
      res.on('end', () => resolve({ repo, statusCode: res.statusCode, body }));
    });
    req.setTimeout(15000, () => req.destroy(new Error('request timed out')));
    req.on('error', (e) => reject({ repo, error: e.message }));
    req.write(data);
    req.end();
  });
};

exports.handler = async (event) => {
  const repos = process.env.GITHUB_REPOS.split(',').map((r) => r.trim()).filter(Boolean);
  const results = await Promise.all(
    repos.map((repo) => doPostRequest(repo).catch((err) => ({ repo: err.repo, error: err.error })))
  );

  const failed = [];
  for (const r of results) {
    if (r.statusCode === 204) {
      console.log(`${r.repo}: Status code 204`);
    } else {
      console.error(`${r.repo}: ` + (r.error ? `Error ${r.error}` : `Unexpected status code ${r.statusCode} ${r.body}`));
      failed.push(r.repo);
    }
  }

  // Fail the invocation, so that it is counted in the Lambda Errors metric (and retried by Lambda).
  if (failed.length > 0) {
    throw new Error(`repository_dispatch failed for: ${failed.join(', ')}`);
  }
};
