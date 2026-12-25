FROM golang:1.22-alpine AS build
RUN apk add --no-cache ca-certificates
WORKDIR /src
COPY server/go.mod server/go.sum ./
RUN go mod download
COPY server/ ./
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /vistavilla-server .

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /vistavilla-server /vistavilla-server
COPY index.html sabitia-bansko-razlog.html ski-bansko-katarino.html kak-da-stignete-ot-sofia.html sedmichen-i-mesechen-prestoy.html robots.txt sitemap.xml site.webmanifest favicon.svg favicon-32x32.png apple-touch-icon.png icon-192.png /static/
COPY en /static/en
COPY css /static/css
COPY js /static/js
COPY img /static/img
ENV STATIC_DIR=/static
ENV ENQUIRY_LOG_PATH=/data/enquiries.jsonl
ENV PORT=8080
EXPOSE 8080
VOLUME ["/data"]
USER nonroot:nonroot
WORKDIR /
ENTRYPOINT ["/vistavilla-server"]