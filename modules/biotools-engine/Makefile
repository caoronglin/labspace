BINARY := lab-biotools
.PHONY: build test race clean

build:
	CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o bin/$(BINARY) ./cmd/lab-biotools

test:
	go test -count=1 ./...

race:
	go test -race -count=1 ./...

clean:
	rm -rf bin
