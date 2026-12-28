// Package smtptest is a mail server for tests. It keeps every email instead of delivering it.
package smtptest

import (
	"errors"
	"io"
	"mime"
	"mime/multipart"
	"mime/quotedprintable"
	"net"
	"net/mail"
	"net/textproto"
	"strings"
	"testing"
	"time"
)

// Server is a running mail server. It has no mailbox for addresses that start with "nobody", and is too busy
// for the first email to one that starts with "later".
type Server struct {
	Port int

	mail chan Email
}

// Email is what a customer gets.
type Email struct {
	To, From, ReplyTo, Subject string
	Text, HTML                 string
}

// New starts a server that stops when the test ends.
func New(t testing.TB) *Server {
	t.Helper()
	ln, err := new(net.ListenConfig).Listen(t.Context(), "tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = ln.Close() })
	s := &Server{Port: ln.Addr().(*net.TCPAddr).Port, mail: make(chan Email, 100)}
	busy := make(chan struct{}, 1)
	busy <- struct{}{}
	go func() {
		for {
			conn, err := ln.Accept()
			if err != nil {
				return
			}
			go s.serve(t, conn, busy)
		}
	}()
	return s
}

// Next waits for an email.
func (s *Server) Next(t testing.TB) Email {
	t.Helper()
	select {
	case m := <-s.mail:
		return m
	case <-time.After(20 * time.Second):
		t.Fatal("no email arrived")
		return Email{}
	}
}

// None makes sure that nothing arrived that Next hasn't returned.
func (s *Server) None(t testing.TB) {
	t.Helper()
	select {
	case m := <-s.mail:
		t.Errorf("an email that nobody expected: %+v", m)
	default:
	}
}

func (s *Server) serve(t testing.TB, conn net.Conn, busy chan struct{}) {
	defer func() { _ = conn.Close() }()
	c := textproto.NewConn(conn)
	say := func(line string) { _ = c.PrintfLine("%s", line) }
	say("220 test")
	to := ""
	for {
		line, err := c.ReadLine()
		if err != nil {
			return
		}
		switch command, rest, _ := strings.Cut(line, ":"); strings.ToUpper(strings.Fields(command + " ")[0]) {
		case "RCPT":
			to = strings.Trim(strings.Fields(rest)[0], "<>")
			switch {
			case strings.HasPrefix(to, "nobody"):
				say("550 5.1.1 <" + to + "> no such mailbox")
				continue
			case strings.HasPrefix(to, "later"):
				select {
				case <-busy:
					say("451 4.3.2 try <" + to + "> again later")
					continue
				default:
				}
			}
			say("250 ok")
		case "DATA":
			say("354 go on")
			m, err := read(c.DotReader())
			if err != nil {
				t.Errorf("read an email: %v", err)
				return
			}
			m.To = to
			s.mail <- m
			say("250 ok")
		case "QUIT":
			say("221 bye")
			return
		default: // EHLO, MAIL, NOOP, RSET.
			say("250 ok")
		}
	}
}

func read(r io.Reader) (Email, error) {
	m, err := mail.ReadMessage(r)
	if err != nil {
		return Email{}, err
	}
	header := func(name string) string {
		text, err := new(mime.WordDecoder).DecodeHeader(m.Header.Get(name))
		if err != nil {
			return m.Header.Get(name)
		}
		return text
	}
	out := Email{From: header("From"), ReplyTo: header("Reply-To"), Subject: header("Subject")}
	_, params, err := mime.ParseMediaType(m.Header.Get("Content-Type"))
	if err != nil {
		return out, err
	}
	for parts := multipart.NewReader(m.Body, params["boundary"]); ; {
		part, err := parts.NextRawPart()
		if errors.Is(err, io.EOF) {
			return out, nil
		}
		if err != nil {
			return out, err
		}
		body, err := io.ReadAll(quotedprintable.NewReader(part))
		if err != nil {
			return out, err
		}
		if strings.HasPrefix(part.Header.Get("Content-Type"), "text/html") {
			out.HTML = string(body)
		} else {
			out.Text = string(body)
		}
	}
}
