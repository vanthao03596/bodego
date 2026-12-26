package httpapi

import "github.com/danielgtaylor/huma/v2/validation"

// The panel shows these when a value gets past its own checks. Those left out
// (URIs, UUIDs, JSON pointers and so on) are for checks this API doesn't use.
func init() {
	validation.MsgUnexpectedProperty = "Thuộc tính không hợp lệ."
	validation.MsgExpectedRFC3339DateTime = "Ngày giờ không hợp lệ."
	validation.MsgExpectedRFC3339Date = "Ngày không hợp lệ."
	validation.MsgExpectedRFC5322Email = "Địa chỉ email không hợp lệ (%v)."
	validation.MsgExpectedRFC5322EmailBare = "Địa chỉ email không hợp lệ."
	validation.MsgExpectedBoolean = "Phải là đúng hoặc sai."
	validation.MsgExpectedNumber = "Phải là một số."
	validation.MsgExpectedInteger = "Phải là số nguyên."
	validation.MsgExpectedString = "Phải là chữ."
	validation.MsgExpectedArray = "Phải là một danh sách."
	validation.MsgExpectedObject = "Dữ liệu không đúng cấu trúc."
	validation.MsgExpectedArrayItemsUnique = "Có giá trị bị trùng."
	validation.MsgExpectedOneOf = "Phải là một trong các giá trị \"%s\"."
	validation.MsgExpectedMinimumNumber = "Phải từ %v trở lên."
	validation.MsgExpectedExclusiveMinimumNumber = "Phải lớn hơn %v."
	validation.MsgExpectedMaximumNumber = "Không được lớn hơn %v."
	validation.MsgExpectedExclusiveMaximumNumber = "Phải nhỏ hơn %v."
	validation.MsgExpectedMinLength = "Nhập ít nhất %d ký tự."
	validation.MsgExpectedMaxLength = "Nhập tối đa %d ký tự."
	validation.MsgExpectedBePattern = "Không đúng dạng %s."
	validation.MsgExpectedMatchPattern = "Không đúng dạng %s."
	validation.MsgExpectedMinItems = "Cần ít nhất %d mục."
	validation.MsgExpectedMaxItems = "Tối đa %d mục."
	validation.MsgExpectedRequiredProperty = "Thiếu %s."
}
