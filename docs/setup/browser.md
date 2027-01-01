# Run Soundfold in your browser

Connect [Navidrome](https://www.navidrome.org/) for music and [Audiobookshelf](https://www.audiobookshelf.org/) for audiobooks and podcasts. Check the [required server versions](../connecting-sources.md#signing-in), then set up the servers you use.

## Serve the app

Download the browser build, `soundfold-browser-<version>.zip`, from [Soundfold releases](https://github.com/Jcanotorr06/soundfold/releases). Extract the whole archive. The folder with `index.html` and `assets/` is the folder your web server serves. Soundfold runs as static files and needs no backend of its own.

For use on one computer, open `http://localhost:5173` after starting a local web server. For use from other devices, give Soundfold its own HTTPS hostname, such as `https://soundfold.example.com`. Serve the build at the root of that hostname. Configure your host to serve existing files as they are and to send `index.html` for app routes like `/settings/about`, keeping the requested URL. This lets a saved link open and lets you reload a page inside Soundfold.

Here is one way to do it with [Caddy](https://caddyserver.com/docs/install). Save this as `Caddyfile` outside the build folder and replace `/srv/soundfold/current` with the path to the extracted folder. On Windows, a path like `"C:/Soundfold/current"` works. Use the site block for the address you want, or keep both. For the HTTPS site, replace the example hostname and set up DNS and a certificate that your browsers trust. Caddy can obtain a certificate for a public hostname when its [certificate requirements](https://caddyserver.com/docs/automatic-https#overview) are met.

```caddyfile
(soundfold) {
    root * /srv/soundfold/current
    route {
        try_files {path} /index.html
        header /index.html Cache-Control "no-cache"
        file_server
    }
}

http://localhost:5173 {
    bind 127.0.0.1 ::1
    import soundfold
}

soundfold.example.com {
    import soundfold
}
```

Run `caddy run --config Caddyfile --adapter caddyfile` from the folder holding the file. If Caddy already runs your sites, add these blocks to its configuration and reload it. Open Soundfold at the address you chose, then open or reload `/settings/about` at the same address. The Soundfold screen should load, including the connection screen if you have yet to sign in.

## Make your servers reachable

Open each server address on the device where you will use Soundfold to check that it can reach the server and trusts its certificate. Servers can stay on your private network. The device must be on that network or connected through your VPN, and it must be able to resolve any private server hostnames. If the browser asks whether Soundfold may access your local network, allow it for your Soundfold site. [Local network access](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Local_network_access)

When you open Soundfold over HTTPS, use HTTPS addresses with trusted certificates for both servers, even on a private network. A reverse proxy can serve HTTPS to the browser while reaching the server over HTTP on the same machine. With `http://localhost:5173`, you can also use a server's local HTTP address. Soundfold asks you to confirm that address. [Mixed content](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Mixed_content)

If you already use a private certificate authority, issue a certificate for each HTTPS hostname and make sure each listening device trusts that authority. With Caddy, supply the certificate and private key in the relevant site block using `tls /path/to/fullchain.pem /path/to/private-key.pem`. Open each site from the listening device to verify that the browser accepts its certificate. [Caddy TLS configuration](https://caddyserver.com/docs/caddyfile/directives/tls)

### Navidrome

Use the address where you normally open Navidrome, including any path prefix you configured. If you use a reverse proxy, forward the path and query string and pass through Navidrome's response headers on API and audio requests. [Navidrome's cross-origin support](../connecting-sources.md#server-access-from-the-browser-app)

For example, if Caddy and Navidrome run on the same machine and Navidrome listens on port 4533, a dedicated HTTPS hostname can use this block. Substitute your hostname and upstream address.

```caddyfile
music.example.com {
    reverse_proxy 127.0.0.1:4533
}
```

In Navidrome, open **Players & API keys** and create a key for this Soundfold install. You can also connect with a Navidrome username and password.

### Audiobookshelf

1. Sign in to Audiobookshelf as an administrator. Open **Settings → General**, then find **Allowed CORS Origins** under **Security**. This is the `allowedOrigins` server setting.
2. Add the exact Soundfold origin from the address bar, including its scheme and any non-default port. Examples are `http://localhost:5173` and `https://soundfold.example.com`. Add each origin you use as its own entry. Leave out the page path and trailing slash. If Soundfold shows an origin in its connection error, you can copy it from there.
3. For a cross-origin connection to Audiobookshelf 3.0.0 or 3.0.1, use the proxy headers below. Apply them only for your exact Soundfold origins. Keep Audiobookshelf's allowlist in place and let it answer preflight (`OPTIONS`) requests. [Why these versions need the proxy headers](../connecting-sources.md#server-access-from-the-browser-app)

Here is the Caddy block for Audiobookshelf running on the same machine on port 13378. Replace the hostname, upstream address and origins with your own, and keep the origins in sync with `allowedOrigins`. Keep one `header Origin` line for each Soundfold origin you use. Leave the `Authorization` and `X-Refresh-Token` request headers intact when forwarding requests. Caddy forwards both by default.

```caddyfile
books.example.com {
    @soundfold {
        header Origin http://localhost:5173
        header Origin https://soundfold.example.com
    }
    header @soundfold {
        Access-Control-Allow-Origin {http.request.header.Origin}
        Access-Control-Allow-Headers "Authorization, Content-Type, Range, X-Refresh-Token, X-Return-Tokens"
        defer
    }
    header +Vary Origin
    reverse_proxy 127.0.0.1:13378
}
```

Let the proxy pass WebSockets through, as Caddy does by itself. Without them, changes on the server can take up to an hour to appear, unless you select **Refresh**.

Enter the proxy's address when connecting Audiobookshelf in Soundfold. If both the proxy and your browser run on the same computer and you use the localhost app, you can also use `http://localhost:8780` as the site address in this block and add `bind 127.0.0.1 ::1`. Keep the Soundfold address itself in the Audiobookshelf allowlist.

## Sign in and check playback

Open Soundfold and choose Navidrome or Audiobookshelf. Enter the server address and sign in with your Navidrome key or password, or your Audiobookshelf username and password. To connect the other server, open **Settings**. Try a track, an audiobook and a podcast episode from the libraries you connected. If sign-in works but the books and podcasts stay empty, check the Audiobookshelf proxy headers above.

## Update the app

1. Download the newer browser build and extract it into a fresh folder.
2. Copy any files under `assets/` from the previous build that are missing from the new folder's `assets/`. The filenames identify their contents. Tabs that are already open can still request these files until you reload them.
3. Point your static web server at the new folder and keep the existing Soundfold URL. This keeps the browser's saved Soundfold data associated with the app.
4. Reload Soundfold when convenient, sign in again and check the version under **Settings → About**. Keep the previous build folder until you have checked the new one. You can remove the copied assets from the new folder once the older tabs have reloaded.
