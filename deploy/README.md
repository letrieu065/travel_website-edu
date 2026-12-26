# Production deployment

## DNS

Create these `A` records at the domain registrar, both pointing to the VM's
static public IP:

```text
vanbuoc.id.vn       -> <VM_PUBLIC_IP>
api.vanbuoc.id.vn   -> <VM_PUBLIC_IP>
```

## VM files

On the VM, copy `deploy/env/server.prod.env.example` to
`deploy/env/server.prod.env` and fill in the real runtime values. The real env
file must stay outside Git.

Set the image tags before starting Compose:

```bash
export SERVER_IMAGE=ghcr.io/letrieu065/natura-travel-server:<git-sha>
export CLIENT_IMAGE=ghcr.io/letrieu065/natura-travel-client:<git-sha>
docker compose -f docker-compose.prod.yml up -d
```

Check status and logs:

```bash
docker compose -f docker-compose.prod.yml ps
docker compose -f docker-compose.prod.yml logs -f --tail=100
```
