# Reconnecting Pinterest

Needed only if the sign-in expires. Each run now saves the replacement sign-in
Pinterest hands back, so an account that keeps running stays connected. The
sign-in lasts about 60 days if nothing runs.

1. Signed in to the Bliss Fox Studio Pinterest account, open this and approve:

   https://www.pinterest.com/oauth/?client_id=1596011&redirect_uri=https://blissfoxstudio.com/&response_type=code&scope=boards:read,boards:write,pins:read,pins:write&state=blissfox

2. You land on blissfoxstudio.com with `?code=...` in the address bar. Copy the
   part after `code=` and before `&`. It expires within minutes.
3. GitHub > Actions > **Pinterest reconnect** > Run workflow. Paste the code and
   leave the other fields alone.
4. Actions > **Pinterest publish** > Run workflow with `verify`. It tests the
   sign-in and posts nothing.

`GH_PAT` must be a valid token with Secrets: Read and write on this repository.

## Turning posting on

Pins live in `data/curated-pins.json`. A Pin posts only when it has
`"approved": true` and the file has `"enabled": true`. The **Pinterest publish**
workflow must also be enabled in Actions.
