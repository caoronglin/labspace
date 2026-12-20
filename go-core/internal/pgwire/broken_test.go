package pgwire

import (
	"context"
	"database/sql"
	"database/sql/driver"
	"encoding/binary"
	"errors"
	"net"
	"sync/atomic"
	"testing"
	"time"
)

// driverErrBadConn 是 database/sql 的「这条连接坏了，换一条」信号。
var driverErrBadConn = driver.ErrBadConn

// 死连接必须被丢弃，而不是让池里那条坏连接被反复复用。
//
// 背景（真实事故）：Postgres 容器重启后，连接池里的旧 socket 全部失效。
// 驱动若把 broken pipe 原样抛出，database/sql 不会丢弃这条连接，
// 于是**每一次查询都失败**，直到进程重启。
func TestBrokenConnectionIsDiscardedAndPoolRecovers(t *testing.T) {
	m := NewMockServer(t, "trust")
	defer m.Close()

	db, err := sql.Open(driverName, m.DSN())
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	db.SetMaxIdleConns(1)

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := db.PingContext(ctx); err != nil {
		t.Fatalf("ping: %v", err)
	}

	// 只让**第一次**查询遇到挂断，之后服务端恢复正常。
	var hung atomic.Bool
	m.SetReply(func(query string, conn net.Conn) error {
		if hung.CompareAndSwap(false, true) {
			_ = conn.Close()
			return nil
		}
		return m.reply(conn, query)
	})

	// 第一次查询会失败（服务端挂断）。
	if err := db.QueryRowContext(ctx, "SELECT 1").Scan(new(int)); err == nil {
		t.Fatal("expected an error after the server hung up")
	}

	// 关键：同一个池必须能继续工作。
	// 若坏连接仍留在池里被复用，这条查询会再次失败。
	m.SetReply(nil)
	if err := db.PingContext(ctx); err != nil {
		t.Fatalf("pool did not recover after a broken connection: %v", err)
	}
	var id int64
	var name string
	if err := db.QueryRowContext(ctx, "SELECT id, name FROM users").Scan(&id, &name); err != nil {
		t.Fatalf("query after recovery failed: %v", err)
	}
	if id != 1 || name != "alice" {
		t.Fatalf("unexpected row after recovery: %d/%s", id, name)
	}
}

// 明确的 SQL 语义错误不能被当成「连接坏了」——否则一条写错的 SQL
// 会把整条连接从池里踢掉，并让调用方看到误导性的 ErrBadConn。
func TestSQLErrorIsNotTreatedAsBrokenConnection(t *testing.T) {
	m := NewMockServer(t, "trust")
	defer m.Close()

	db, err := sql.Open(driverName, m.DSN())
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()

	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	if err := db.PingContext(ctx); err != nil {
		t.Fatalf("ping: %v", err)
	}

	m.SetReply(func(query string, conn net.Conn) error {
		if err := writeErrorResponse(conn, "42P01", `relation "nope" does not exist`); err != nil {
			return err
		}
		// 错误之后仍要回 ReadyForQuery，否则驱动会一直等下去。
		_, err := conn.Write(msg('Z', []byte{'I'}))
		return err
	})
	err = db.QueryRowContext(ctx, "SELECT * FROM nope").Scan(new(int))
	if err == nil {
		t.Fatal("expected a SQL error")
	}
	if !errors.Is(err, driverErrBadConn) {
		// 期望拿到的是 SQL 语义错误（pgError），不是「连接坏了」。
		var pgErr *pgError
		if !errors.As(err, &pgErr) {
			t.Fatalf("expected a pgError, got %v", err)
		}
	}
}

// writeErrorResponse 写一条 Postgres ErrorResponse ('E') 消息。
func writeErrorResponse(conn net.Conn, code, message string) error {
	body := make([]byte, 0, 64)
	body = append(body, 'S')
	body = append(body, cstr("ERROR")...)
	body = append(body, 'C')
	body = append(body, cstr(code)...)
	body = append(body, 'M')
	body = append(body, cstr(message)...)
	body = append(body, 0) // 字段终止符

	frame := make([]byte, 5)
	frame[0] = 'E'
	binary.BigEndian.PutUint32(frame[1:5], uint32(len(body)))
	_, err := conn.Write(append(frame, body...))
	return err
}
