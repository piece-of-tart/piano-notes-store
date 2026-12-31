FROM golang:1.27.5-bookworm@sha256:d545147393d9f53226bb60624f0f53a6173493c9d3eb456ec800e15b9152036e AS golang
ENV GOTOOLCHAIN=local

FROM golang AS gateway-build
RUN --mount=type=cache,target=/root/.cache/go-build \
    go install github.com/versity/versitygw/cmd/versitygw@v1.0.17

FROM golang AS backend
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download && go mod verify
COPY cmd/ cmd/
COPY contracts/ contracts/
COPY internal/ internal/
RUN --mount=type=cache,target=/root/.cache/go-build \
    mkdir /out && CGO_ENABLED=0 go build -mod=readonly -trimpath -buildvcs=false -ldflags="-s -w" \
      -o /out/ ./cmd/api ./cmd/worker ./cmd/migrate ./cmd/seed ./cmd/admin

FROM node:22-bookworm-slim@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e AS frontend
WORKDIR /src/web
COPY web/package.json web/package-lock.json web/.npmrc ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY web/ ./
RUN npm run build

FROM debian:bookworm-slim@sha256:8fc23199a66929a35c183c2592c022cd5a99f07fd512fc0e1b9cee4b7329fe2c AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl \
    && rm -rf /var/lib/apt/lists/*
USER 65534:65534

FROM runtime AS storage
USER root
COPY --from=gateway-build /go/bin/versitygw /usr/local/bin/versitygw
RUN mkdir -p /storage/data /storage/meta && chown -R nobody:nogroup /storage
USER 65534:65534
EXPOSE 9000
ENTRYPOINT ["/usr/local/bin/versitygw"]
CMD ["--quiet","--health","/health","--port",":9000","posix","--sidecar","/storage/meta","/storage/data"]

FROM runtime AS api
COPY --from=backend /out/api /usr/local/bin/api
ENV LISTEN=:8080
EXPOSE 8080
ENTRYPOINT ["/usr/local/bin/api"]

FROM runtime AS migrate
COPY --from=backend /out/migrate /usr/local/bin/migrate
ENTRYPOINT ["/usr/local/bin/migrate"]

FROM runtime AS admin
COPY --from=backend /out/admin /usr/local/bin/admin
ENTRYPOINT ["/usr/local/bin/admin"]

FROM runtime AS renderer
USER root
RUN apt-get update && apt-get install -y --no-install-recommends poppler-utils util-linux fonts-liberation imagemagick \
    && rm -rf /var/lib/apt/lists/*
USER 65534:65534

FROM renderer AS worker
COPY --from=backend /out/worker /usr/local/bin/worker
ENTRYPOINT ["/usr/local/bin/worker"]

FROM renderer AS seed
COPY --from=backend /out/seed /usr/local/bin/seed
ENV SEED_ROOT=/seed
ENTRYPOINT ["/usr/local/bin/seed"]

FROM nginxinc/nginx-unprivileged:1.28-alpine@sha256:7377697a821c131a924a7105fafbe7414db4e9fcc77a6f08f776f33f141ec3f8 AS web
COPY deploy/nginx/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=frontend /src/web/dist/ /usr/share/nginx/html/
USER 101:101
EXPOSE 8080
ENTRYPOINT ["nginx","-g","daemon off;"]
