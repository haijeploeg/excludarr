# Excludarr Helm chart

```bash
helm install excludarr oci://ghcr.io/haijeploeg/charts/excludarr --namespace excludarr --create-namespace
```

The chart version equals the Excludarr version. After installing, Helm prints how to open the web
interface and where to find the setup code for the first administrator.

With an ingress:

```yaml
ingress:
  enabled: true
  className: nginx
  hosts: [excludarr.example.com]
  tls:
    - secretName: excludarr-tls
      hosts: [excludarr.example.com]
```

With the Gateway API, attached to a Gateway you already have:

```yaml
httpRoute:
  enabled: true
  parentRefs:
    - name: my-gateway
      namespace: gateway-system
      sectionName: https
  hostnames: [excludarr.example.com]
secureCookie: true   # the listener uses HTTPS; the chart cannot see that
```

The ingress and route hosts are allowed as browser hosts automatically; add others under `allowedHosts`.
Radarr and Sonarr in the same cluster can read a filtered list from
`http://<service>.<namespace>.svc:8484/lists/<name>?apikey=...` without that.

All options are in [values.yaml](values.yaml). Good to know:

- **One pod.** Excludarr keeps its state in a SQLite file, so the chart has no replica count. Use a
  volume with working file locks; NFS is a poor fit.
- **The volume stays.** `helm uninstall` keeps the claim unless `persistence.keep` is `false`.
- **Settings live in the volume.** The web interface writes `/config/excludarr.yml`. Keep API keys in
  a Secret by passing it with `envFrom` and writing `${RADARR_API_KEY}` in that file.
- The pod runs as user 1000 without root, capabilities or a writable root filesystem.
