# GitHub integration environment

The GitHub integration uses a [legacy Codex Cloud environment](https://learn.chatgpt.com/docs/environments/cloud-environment). Select NemoDoc’s repository when configuring that environment. Keep the environment’s Node version in the range from [package.json](../package.json). A Linux environment that runs browser tests also needs Chromium and its system dependencies:

```sh
npm ci
npx playwright install --with-deps chromium
```

See the [GitHub code review setup](https://learn.chatgpt.com/docs/third-party/github) for account permissions and pull-request review triggers.
