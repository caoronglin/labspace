FROM golang:1.24-alpine AS builder
WORKDIR /src
COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/lab-biotools ./cmd/lab-biotools

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=builder /out/lab-biotools /usr/local/bin/lab-biotools
EXPOSE 8095
USER nonroot:nonroot
ENTRYPOINT ["/usr/local/bin/lab-biotools", "serve", "--addr", ":8095"]
