FROM golang:1.27.5-bookworm@sha256:d545147393d9f53226bb60624f0f53a6173493c9d3eb456ec800e15b9152036e AS backend
WORKDIR /src
COPY go.mod ./
COPY cmd/ cmd/
RUN CGO_ENABLED=0 go build -mod=readonly -trimpath -ldflags="-s -w" -o /api ./cmd/api

FROM scratch AS api
COPY --from=backend /api /api
USER 65534:65534
EXPOSE 8080
ENTRYPOINT ["/api"]
