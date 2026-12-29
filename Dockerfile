FROM golang:1.26-bookworm AS gateway-build
RUN go install github.com/versity/versitygw/cmd/versitygw@v1.0.17

FROM debian:bookworm-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl \
    && rm -rf /var/lib/apt/lists/*

FROM runtime AS storage
COPY --from=gateway-build /go/bin/versitygw /usr/local/bin/versitygw
RUN mkdir -p /storage/data /storage/meta && chown -R nobody:nogroup /storage
USER nobody
EXPOSE 9000
ENTRYPOINT ["/usr/local/bin/versitygw"]
CMD ["--quiet","--health","/health","--port",":9000","posix","--sidecar","/storage/meta","/storage/data"]

FROM golang:1.26-bookworm AS backend
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY cmd/ cmd/
COPY contracts/ contracts/
COPY internal/ internal/
RUN CGO_ENABLED=0 go build -mod=readonly -trimpath -o /out/piano ./cmd/piano

FROM node:22-bookworm-slim AS frontend
WORKDIR /src/web
COPY web/package.json web/package-lock.json web/.npmrc ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
COPY contracts/ /src/contracts/
COPY tests/fixtures/ /src/tests/fixtures/
COPY internal/market/composers.json internal/market/tonalities.json /src/internal/market/
COPY internal/media/scores/catalog.json /src/internal/media/scores/catalog.json
COPY internal/media/classical/catalog.json /src/internal/media/classical/catalog.json
COPY internal/media/arrangements/catalog.json /src/internal/media/arrangements/catalog.json
RUN npm run build

FROM runtime AS app
RUN apt-get update && apt-get install -y --no-install-recommends poppler-utils util-linux fonts-liberation \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=backend /out/piano /usr/local/bin/piano
COPY --from=frontend /src/web/dist /app/web/dist
USER nobody
ENV LISTEN=:8080
EXPOSE 8080
ENTRYPOINT ["/usr/local/bin/piano"]
CMD ["serve"]
